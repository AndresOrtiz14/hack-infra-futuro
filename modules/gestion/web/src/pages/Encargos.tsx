import { useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../lib/auth'
import { ventasApi } from '../api/ventas'
import { dteApi } from '../api/dte'
import { emisorApi, type Emisor } from '../api/emisor'
import { useSucursal } from '../lib/sucursal'
import { emisorDelLocal, localParaElPapel } from '../lib/direccion-del-local'
import { cabeceraDelTicket } from '../lib/datos-negocio'
import { folioDelPapel, lineaDelPapel } from '../lib/papel-tributario'
import { referenciaDelEncargo } from '../lib/ticket-de-venta'
import { Ticket, imprimirTicket, type DatosTicket } from '../components/Ticket'
import { intentoPara, type IntentoDeGuardado } from '../lib/intento-de-guardado'
import { documentoAlCambiarLaEmision, documentoPorDefecto, type DocumentoDeVenta } from '../lib/documento-de-venta'
import { encargosApi, type Encargo } from '../api/encargos'
import { clientesApi, type Cliente } from '../api/clientes'
import { productosApi, type Producto } from '../api/productos'
import { useFetch } from '../lib/useFetch'
import { cobroDelRetiro } from '../lib/saldo-del-retiro'
import { pesosParaEscribir } from '../lib/numero-escrito'
import { toast } from '../lib/toast'
import { clp, fecha, hoyLocal } from '../lib/format'
import { SelectorDeProducto } from '../components/SelectorDeProducto'
import { useCajaCerradaEnEncargos } from '../components/CajaCerradaEnEncargos'
import { PedirClaveDeAdmin } from '../components/PedirClaveDeAdmin'
import { mostradorApi } from '../api/mostrador'
import { detalleDelError } from '../api/error-con-detalle'
import { autorizacionQuePideElEncargo } from '../lib/precio-del-encargo'
import { AvisoConsolidado } from '../components/SelectorSucursal'
import {
  anulacionDelEncargo,
  avisoDelRetiro,
  AVISO_ENTREGA_SIN_BOLETA,
  CLIENTE_NUEVO,
  CODIGO_ENCARGO_CON_BOLETA_EMITIDA,
  CODIGO_INTERNO_SIN_AUTORIZAR,
  cuerpoDelRetiro,
  documentosDelRetiro,
  nombreDelDocumentoDelRetiro,
  pideClaveParaEntregarSinBoleta,
  seRetiranManana,
  clientesParaEncargo,
  hayAlgoEncargado,
  itemsDelEncargo,
  pesosDe,
  porQueNoSeCorrige,
  quienRetira,
  renglonesDelEncargo,
  tieneQuienRetira,
  totalDelEncargo,
} from '../lib/encargo'
import {
  Badge,
  Button,
  CampoCantidad,
  CampoPesos,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  Loading,
  Modal,
  PageHeader,
  Select,
} from '../components/ui'

/**
 * LA TORTA DEL SÁBADO.
 *
 * Un encargo no es una venta: es una promesa con plata adelantada. Por eso acá
 * no se emite nada al tomarlo, solo entra el abono a la caja (lo que en el
 * código se llama `senia`). El documento sale
 * el día que el cliente pasa a buscarlo, que es cuando la mercadería de verdad
 * se va del local.
 */
export function Encargos() {
  const encargosQ = useFetch<Encargo[]>(() => encargosApi.pendientes())
  const clientesQ = useFetch<Cliente[]>(() => clientesApi.listar())
  const [tomando, setTomando] = useState(false)
  /** El encargo que se está entregando, mientras se elige caja y medio de pago. */
  const [retirando, setRetirando] = useState<Encargo | null>(null)
  /** El que se va a anular, mientras se confirma qué pasa con su abono. */
  const [anulando, setAnulando] = useState<Encargo | null>(null)
  /** Al que se le suma otro abono. */
  const [abonando, setAbonando] = useState<Encargo | null>(null)
  /** El que se está corrigiendo: otra cantidad, otro día, otra nota. */
  const [corrigiendo, setCorrigiendo] = useState<Encargo | null>(null)
  const { config } = useAuth()
  const emisorQ = useFetch<Emisor | null>(() => emisorApi.get().catch(() => null))
  const { local } = useSucursal()
  const [ticket, setTicket] = useState<DatosTicket | null>(null)

  /**
   * LA BOLETA DEL RETIRO, AL PAPEL. Antes el encargo se entregaba y no salía
   * nada impreso: el cliente se iba sin su boleta y el comerciante tenía que ir
   * a Mis ventas a buscarla. Sale con lo que ya abonó y lo que paga hoy.
   */
  async function imprimirRetiro(encargo: Encargo, ventaId: string, medioPago: string) {
    try {
      const venta = await ventasApi.consultar(ventaId)
      const papel = venta.tipoDocumento !== 'ticket' ? await dteApi.paraElPapel(ventaId) : null
      setTicket({
        ...cabeceraDelTicket(config),
        emisor: emisorDelLocal(emisorQ.data ?? null, localParaElPapel(local)),
        tipoDocumento: venta.tipoDocumento,
        correlativo: venta.correlativo,
        folio: folioDelPapel(papel?.folio, venta),
        tipoDte: papel?.tipoDte ?? null,
        timbrePng: papel?.timbrePng ?? null,
        fecha: venta.fecha,
        lineas: venta.lineas.map(lineaDelPapel),
        neto: venta.totales.netoGravado,
        exento: venta.totales.exento,
        iva: venta.totales.iva,
        total: venta.totales.total,
        // Como detalle y no como medio: lo que se paga hoy es el saldo, no el
        // total, así que el redondeo del efectivo del total no corresponde.
        detalleDelPago: NOMBRE_MEDIO[medioPago] ?? medioPago,
        clienteNombre: nombreCliente(encargo.clienteId),
        referencia: referenciaDelEncargo(encargo),
      })
      imprimirTicket()
    } catch {
      toast('El encargo quedó entregado, pero no se pudo imprimir la boleta. Imprímela desde Mis ventas.', 'error')
    }
  }

  const clientePorId = useMemo(() => {
    const porId = new Map((clientesQ.data ?? []).map((c) => [c.id, c]))
    return (id: string) => quienRetira(porId.get(id))
  }, [clientesQ.data])
  const nombreCliente = (id: string) => clientePorId(id).nombre

  const encargos = encargosQ.data ?? []
  const hoy = hoyLocal()
  const paraHoy = encargos.filter((e) => e.fechaRetiro <= hoy)
  const manana = seRetiranManana(encargos, hoy)
  const porCobrar = encargos.reduce((suma, e) => suma + e.saldo, 0)

  async function accion(fn: () => Promise<unknown>, mensaje: string) {
    try {
      await fn()
      toast(mensaje)
      encargosQ.reload()
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo', 'error')
    }
  }

  return (
    <div>
      <PageHeader
        title="Encargos"
        subtitle="Lo que tienes que tener listo. El abono ya entró a la caja; al retirar se cobra solo el saldo."
        action={<Button onClick={() => setTomando(true)}>+ Tomar encargo</Button>}
      />

      <AvisoConsolidado accion="tomar un encargo" />

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
        {/* PARA HOY primero: es la única cifra que cambia lo que se hace esta
            mañana. Los atrasados suman acá a propósito, para que el que no
            vinieron a buscar no desaparezca de la vista. */}
        <Card className="p-5">
          <div className="text-sm text-gris">Para hoy</div>
          <div className="font-mono tabular-nums text-2xl font-medium">{paraHoy.length}</div>
          <div className="mt-1 text-xs text-gris">
            {paraHoy.length === 1 ? '1 encargo por entregar' : `${paraHoy.length} encargos por entregar`}
          </div>
        </Card>
        <Card className="p-5">
          <div className="text-sm text-gris">Por cobrar al retirar</div>
          <div className="font-mono tabular-nums text-2xl font-medium">{clp(porCobrar)}</div>
          <div className="mt-1 text-xs text-gris">Sin contar los abonos, que ya entraron</div>
        </Card>
      </div>

      {/* SE RETIRAN MAÑANA (24-10-2026): lo que hay que empezar hoy. Es lo
          mismo que avisa la campana del dueño el día antes. */}
      {manana.length > 0 && (
        <Card className="mb-4 p-5">
          <h2 className="font-semibold">Se retiran mañana</h2>
          <ul className="mt-2 divide-y divide-linea">
            {manana.map((e) => (
              <li key={e.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm">
                <span>
                  <span className="font-medium">{nombreCliente(e.clienteId)}</span>
                  <span className="text-gris"> · {e.items.map((i) => `${i.cantidad} ${i.descripcion}`).join(' · ')}</span>
                </span>
                <Badge tone={e.estado === 'listo' ? 'green' : 'gray'}>{e.estado}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {encargosQ.loading && <Loading />}
      {encargosQ.error !== null && <ErrorBox message={encargosQ.error} />}
      {encargosQ.data !== null && encargos.length === 0 && (
        <EmptyState message="No tienes encargos pendientes." />
      )}

      {encargos.length > 0 && (
        <Card sinBorde className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-linea bg-bgsoft/70 text-left text-xs font-medium uppercase tracking-[0.06em] text-grisclaro">
              <tr>
                <th className="px-4 py-3 font-medium">Retira</th>
                <th className="px-4 py-3 font-medium">Cliente</th>
                <th className="px-4 py-3 font-medium">Qué lleva</th>
                <th className="px-4 py-3 text-right font-medium">Total</th>
                <th className="px-4 py-3 text-right font-medium">Abono</th>
                <th className="px-4 py-3 text-right font-medium">Falta</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-linea">
              {encargos.map((e) => (
                <tr key={e.id} className="transition-colors hover:bg-bgsoft">
                  <td className="px-4 py-3 whitespace-nowrap">
                    {fecha(e.fechaRetiro)}
                    {e.fechaRetiro < hoy && (
                      <div className="text-xs text-gris">no lo vinieron a buscar</div>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium">{nombreCliente(e.clienteId)}</div>
                    {clientePorId(e.clienteId).telefono !== null && (
                      <div className="text-xs text-gris">{clientePorId(e.clienteId).telefono}</div>
                    )}
                    {e.notas !== null && <div className="text-xs text-gris">{e.notas}</div>}
                  </td>
                  <td className="px-4 py-3 text-xs text-gris">
                    {e.items.map((i) => `${i.cantidad} ${i.descripcion}`).join(' · ')}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">{clp(e.total)}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-gris">{clp(e.senia)}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums font-medium">{clp(e.saldo)}</td>
                  <td className="px-4 py-3">
                    {/* En la tablet los tres botones en una línea quedaban
                        cortados por el borde: se acomodan en dos si no caben. */}
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <Badge tone={e.estado === 'listo' ? 'green' : 'gray'}>{e.estado}</Badge>
                      {e.estado === 'pendiente' && (
                        <Button
                          variant="ghost"
                          onClick={() => void accion(() => encargosApi.marcarListo(e.id), 'Encargo listo')}
                        >
                          Está listo
                        </Button>
                      )}
                      <Button variant="ghost" onClick={() => setRetirando(e)}>
                        Lo retira
                      </Button>
                      {e.saldo > 0 && (
                        <Button variant="ghost" onClick={() => setAbonando(e)}>
                          Otro abono
                        </Button>
                      )}
                      <Button variant="ghost" onClick={() => setCorrigiendo(e)}>
                        Corregir
                      </Button>
                      <Button variant="ghost" onClick={() => setAnulando(e)}>
                        Anular
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {retirando !== null && (
        <FormularioRetiro
          encargo={retirando}
          onClose={() => setRetirando(null)}
          onRetirado={(ventaId, medioPago) => {
            const entregado = retirando
            setRetirando(null)
            encargosQ.reload()
            void imprimirRetiro(entregado, ventaId, medioPago)
          }}
        />
      )}

      {anulando !== null && (
        <ConfirmarAnulacion
          encargo={anulando}
          nombre={nombreCliente(anulando.clienteId)}
          onClose={() => setAnulando(null)}
          onAnulado={() => {
            setAnulando(null)
            encargosQ.reload()
          }}
          onTerminarEntrega={() => {
            // Su boleta ya salió (H2): lo que corresponde es entregarlo.
            setRetirando(anulando)
            setAnulando(null)
          }}
        />
      )}

      {abonando !== null && (
        <FormularioAbono
          encargo={abonando}
          nombre={nombreCliente(abonando.clienteId)}
          onClose={() => setAbonando(null)}
          onAbonado={() => {
            setAbonando(null)
            encargosQ.reload()
          }}
        />
      )}

      {corrigiendo !== null && (
        <FormularioCorreccion
          encargo={corrigiendo}
          nombre={nombreCliente(corrigiendo.clienteId)}
          onClose={() => setCorrigiendo(null)}
          onCorregido={() => {
            setCorrigiendo(null)
            encargosQ.reload()
          }}
        />
      )}

      <Ticket datos={ticket} />

      {tomando && (
        <FormularioEncargo
          clientes={clientesQ.data ?? []}
          onClose={() => setTomando(false)}
          onTomado={() => {
            setTomando(false)
            encargosQ.reload()
            // Puede venir con alguien nuevo: sin esto la lista lo llamaba "Cliente".
            clientesQ.reload()
          }}
        />
      )}
    </div>
  )
}

/**
 * "ERAN DOS TORTAS, NO UNA" (29-11-2026). Corrige lo encargado, el día del
 * retiro o la nota sin anular el encargo. El abono que ya dejó no se toca: si
 * el total cambia, se ve lo que falta ahora.
 */
function FormularioCorreccion({
  encargo,
  nombre,
  onClose,
  onCorregido,
}: {
  encargo: Encargo
  nombre: string
  onClose: () => void
  onCorregido: () => void
}) {
  const productosQ = useFetch<Producto[]>(() => productosApi.listar())
  const productos = productosQ.data ?? []
  const [fechaRetiro, setFechaRetiro] = useState(encargo.fechaRetiro)
  const [notas, setNotas] = useState(encargo.notas ?? '')
  const [renglones, setRenglones] = useState<Renglon[]>(() => renglonesDelEncargo(encargo.items))
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [aAutorizar, setAAutorizar] = useState<PedidoDeAutorizacion | null>(null)

  const total = totalDelEncargo(renglones)
  const saldo = Math.max(0, total - encargo.senia)
  const motivo = porQueNoSeCorrige(renglones, encargo.senia)

  function cambiar(indice: number, cambio: Partial<Renglon>) {
    setRenglones((prev) => prev.map((r, i) => (i === indice ? { ...r, ...cambio } : r)))
  }

  function elegirProducto(indice: number, productoId: string) {
    const producto = productos.find((p) => p.id === productoId)
    cambiar(indice, {
      productoId,
      descripcion: producto?.nombre ?? '',
      precioUnitario: producto === undefined ? renglones[indice].precioUnitario : String(producto.precio),
    })
  }

  /** `autorizacionDescuentoId`: la que dio un administrador, cuando el precio pasa el tope (H5). */
  async function guardar(autorizacionDescuentoId?: string) {
    setGuardando(true)
    setError(null)
    try {
      const corregido = await encargosApi.corregir(encargo.id, {
        fechaRetiro,
        notas: notas.trim() === '' ? null : notas.trim(),
        items: itemsDelEncargo(renglones),
        ...(autorizacionDescuentoId === undefined ? {} : { autorizacionDescuentoId }),
      })
      toast(corregido.saldo > 0 ? `Encargo corregido. Ahora falta ${clp(corregido.saldo)}` : 'Encargo corregido. Ya está pagado')
      onCorregido()
    } catch (e) {
      // Un precio bajo la lista más allá del tope: no se guardó nada, se pide la clave.
      const pide = autorizacionQuePideElEncargo(e, renglones, (id) => productos.find((p) => p.id === id)?.precio)
      if (pide !== null) {
        setAAutorizar(pide)
        return
      }
      setError(e instanceof Error ? e.message : 'No se pudo corregir el encargo')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`Corregir el encargo de ${nombre}`}>
      <div className="space-y-3">
        <Field label="Cuándo lo retira">
          <Input type="date" value={fechaRetiro} onChange={(e) => setFechaRetiro(e.target.value)} />
        </Field>

        <div className="space-y-2">
          {renglones.map((r, i) => (
            <div key={i} className="grid grid-cols-12 items-end gap-2 rounded-xl border border-linea p-3">
              <div className="col-span-12 sm:col-span-6">
                <span className="mb-1 block text-xs font-medium text-gris">Qué lleva</span>
                <SelectorDeProducto
                  productos={productos}
                  value={r.productoId}
                  onChange={(productoId) => elegirProducto(i, productoId)}
                  etiqueta="Qué lleva"
                  placeholder="Escribe o escanea, o déjalo en blanco si es a pedido"
                  detalle={(p) => clp(p.precio)}
                />
              </div>
              <div className="col-span-4 sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-gris" htmlFor={`corregir-cant-${i}`}>
                  Cuántos
                </label>
                <CampoCantidad id={`corregir-cant-${i}`} value={r.cantidad} onChange={(valor) => cambiar(i, { cantidad: valor })} />
              </div>
              <div className="col-span-6 sm:col-span-3">
                <label className="mb-1 block text-xs font-medium text-gris" htmlFor={`corregir-precio-${i}`}>
                  Precio c/u ($)
                </label>
                <CampoPesos
                  id={`corregir-precio-${i}`}
                  value={r.precioUnitario}
                  onChange={(digitos) => cambiar(i, { precioUnitario: digitos })}
                  placeholder="0"
                />
              </div>
              <div className="col-span-2 text-right sm:col-span-1">
                {renglones.length > 1 && (
                  <Button
                    variant="ghost"
                    onClick={() => setRenglones((p) => p.filter((_, j) => j !== i))}
                    aria-label="Sacar este renglón"
                    title="Sacar este renglón"
                  >
                    ×
                  </Button>
                )}
              </div>
              <div className="col-span-12">
                <label className="mb-1 block text-xs font-medium text-gris" htmlFor={`corregir-desc-${i}`}>
                  Cómo lo quiere
                </label>
                <Input
                  id={`corregir-desc-${i}`}
                  value={r.descripcion}
                  onChange={(e) => cambiar(i, { descripcion: e.target.value })}
                />
              </div>
            </div>
          ))}
          <Button variant="ghost" onClick={() => setRenglones((p) => [...p, { ...RENGLON_VACIO }])}>
            + Otra cosa
          </Button>
        </div>

        <div className="flex justify-between rounded border border-linea px-4 py-3 text-sm">
          <span className="text-gris">Total del encargo</span>
          <span className="font-mono tabular-nums">{clp(total)}</span>
        </div>
        <div className="flex justify-between px-4 text-sm">
          <span className="text-gris">Ya dejó de abono</span>
          <span className="font-mono tabular-nums">{clp(encargo.senia)}</span>
        </div>
        <div className="flex justify-between px-4 text-sm">
          <span className="text-gris">Queda debiendo</span>
          <span className="font-mono tabular-nums font-medium">{clp(saldo)}</span>
        </div>

        <Field label="Notas">
          <Input value={notas} onChange={(e) => setNotas(e.target.value)} placeholder="Feliz cumpleaños Sofía, retira la mamá" />
        </Field>

        {motivo !== null && <p className="text-sm text-error">{motivo}</p>}
        {error !== null && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void guardar()} disabled={guardando || motivo !== null}>
            {guardando ? 'Guardando' : 'Guardar cambios'}
          </Button>
        </div>
      </div>
      {aAutorizar !== null && (
        <ClaveDelPrecioBajoLaLista
          pedido={aAutorizar}
          verbo="Autorizar y guardar"
          onClose={() => setAAutorizar(null)}
          onAutorizado={async (autorizacionId) => {
            setAAutorizar(null)
            await guardar(autorizacionId)
          }}
        />
      )}
    </Modal>
  )
}

interface Renglon {
  productoId: string
  descripcion: string
  cantidad: string
  precioUnitario: string
}

const RENGLON_VACIO: Renglon = { productoId: '', descripcion: '', cantidad: '1', precioUnitario: '' }

function FormularioEncargo({
  clientes,
  onClose,
  onTomado,
}: {
  clientes: Cliente[]
  onClose: () => void
  onTomado: () => void
}) {
  const productosQ = useFetch<Producto[]>(() => productosApi.listar())
  // Arranca en "alguien nuevo": casi todos los encargos son de gente que
  // llama por teléfono y no está cargada.
  const [clienteId, setClienteId] = useState(CLIENTE_NUEVO)
  const [nombreNuevo, setNombreNuevo] = useState('')
  const [telefonoNuevo, setTelefonoNuevo] = useState('')
  // El cliente que ya se creó en un intento anterior: si el encargo falló
  // después, volver a tocar "Tomar encargo" no crea a la misma persona dos veces.
  const [clienteCreado, setClienteCreado] = useState<string | null>(null)
  const elegibles = clientesParaEncargo(clientes)
  const [fechaRetiro, setFechaRetiro] = useState(hoyLocal())
  const [notas, setNotas] = useState('')
  const [senia, setSenia] = useState('')
  const [medioPago, setMedioPago] = useState('efectivo')
  const [renglones, setRenglones] = useState<Renglon[]>([{ ...RENGLON_VACIO }])
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [aAutorizar, setAAutorizar] = useState<PedidoDeAutorizacion | null>(null)
  // La autorización que ya dio un administrador: otro reintento del mismo
  // envío (la caja cerrada, la señal cortada) la vuelve a mandar.
  const autorizada = useRef<string | undefined>(undefined)
  const intento = useRef<IntentoDeGuardado | null>(null)
  // Con la caja cerrada, la seña pregunta como Vender (H6 del 03-12).
  const caja = useCajaCerradaEnEncargos(() => void guardar())

  const productos = productosQ.data ?? []

  /** Lo que el cliente ve escrito antes de dejar el abono. */
  const total = totalDelEncargo(renglones)
  const saldo = Math.max(0, total - pesosDe(senia))

  function elegirProducto(indice: number, productoId: string) {
    const producto = productos.find((p) => p.id === productoId)
    setRenglones((prev) =>
      prev.map((r, i) =>
        i === indice
          ? {
              ...r,
              productoId,
              // "Cómo lo quiere" queda para lo que se escribe (#166): el nombre va aparte.
              nombreDelProducto: producto?.nombre,
              precioUnitario: producto === undefined ? r.precioUnitario : String(producto.precio),
            }
          : r,
      ),
    )
  }

  const completo = tieneQuienRetira(clienteId, nombreNuevo) && hayAlgoEncargado(renglones)

  /** `autorizacionDescuentoId`: la que dio un administrador, cuando el precio pasa el tope (H5). */
  async function guardar(autorizacionDescuentoId: string | undefined = autorizada.current) {
    setGuardando(true)
    setError(null)
    try {
      let quien = clienteId
      if (quien === CLIENTE_NUEVO) {
        quien =
          clienteCreado ??
          (
            await clientesApi.crear({
              nombre: nombreNuevo.trim(),
              contacto: telefonoNuevo.trim() === '' ? null : { telefono: telefonoNuevo.trim() },
            })
          ).id
        setClienteCreado(quien)
      }
      const pedido = {
        clienteId: quien,
        fechaRetiro,
        notas: notas.trim() === '' ? undefined : notas.trim(),
        senia: senia === '' ? undefined : pesosDe(senia),
        // EL MEDIO VA SIEMPRE QUE HAY ABONO (auditoría del 12-11-2026, S1): a qué
        // cuenta entra lo resuelve el backend desde el medio. Antes se mandaba
        // solo si la pantalla alcanzó a cargar las cuentas, y sin él la seña
        // quedaba anotada sin entrar a ninguna caja.
        medioPago: pesosDe(senia) > 0 ? medioPago : undefined,
        items: itemsDelEncargo(renglones),
      }
      // La clave del intento: el reintento por señal cortada no mete el abono dos veces.
      // La autorización no entra en la firma: el 409 no guardó nada, y el
      // reenvío con ella es el mismo encargo, con la misma clave.
      intento.current = intentoPara(intento.current, pedido, 'encargo')
      const datos = autorizacionDescuentoId === undefined ? pedido : { ...pedido, autorizacionDescuentoId }
      await encargosApi.tomar(caja.cuerpo(datos), intento.current.clave)
      toast('Encargo tomado')
      onTomado()
    } catch (e) {
      if (caja.preguntaSiEsLaCaja(e)) return
      // Un precio bajo la lista más allá del tope: no se tomó nada, se pide la clave.
      const pide = autorizacionQuePideElEncargo(e, renglones, (id) => productos.find((p) => p.id === id)?.precio)
      if (pide !== null) {
        setAAutorizar(pide)
        return
      }
      setError(e instanceof Error ? e.message : 'No se pudo tomar el encargo')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Tomar un encargo">
      <div className="space-y-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Cliente">
            <Select value={clienteId} onChange={(e) => setClienteId(e.target.value)}>
              <option value={CLIENTE_NUEVO}>Alguien nuevo</option>
              {elegibles.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nombre}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Cuándo lo retira">
            <Input
              type="date"
              value={fechaRetiro}
              onChange={(e) => setFechaRetiro(e.target.value)}
            />
          </Field>
          {clienteId === CLIENTE_NUEVO && (
            <>
              <Field label="Nombre">
                <Input
                  value={nombreNuevo}
                  onChange={(e) => {
                    setNombreNuevo(e.target.value)
                    setClienteCreado(null)
                  }}
                  placeholder="Quién lo viene a buscar"
                />
              </Field>
              <Field label="Teléfono">
                <Input
                  value={telefonoNuevo}
                  onChange={(e) => {
                    setTelefonoNuevo(e.target.value)
                    setClienteCreado(null)
                  }}
                  inputMode="tel"
                  placeholder="Para avisarle que está listo"
                />
              </Field>
            </>
          )}
        </div>

        <div className="space-y-2">
          {renglones.map((r, i) => (
            <div key={i} className="grid grid-cols-12 items-end gap-2 rounded-xl border border-linea p-3">
              <div className="col-span-12 sm:col-span-6">
                {/* Un encargo suele ser algo que NO está en el catálogo (una
                    torta a pedido), así que la descripción se puede escribir a
                    mano y el producto es opcional. Las etiquetas van a la
                    vista: "Cantidad" y "Precio" no se adivinan por el ancho de
                    la casilla. */}
                {/* Con buscador y no la lista entera del catálogo: con dos mil
                    productos había que bajar a mano hasta encontrarlo. En blanco
                    queda como algo a pedido. */}
                <div className="mb-1 flex items-baseline justify-between gap-2">
                  <span className="text-xs font-medium text-gris">Qué lleva</span>
                  {r.productoId !== '' && (
                    <button
                      type="button"
                      className="text-xs text-acento hover:underline"
                      onClick={() => elegirProducto(i, '')}
                    >
                      Es algo a pedido
                    </button>
                  )}
                </div>
                <SelectorDeProducto
                  productos={productos}
                  value={r.productoId}
                  onChange={(productoId) => elegirProducto(i, productoId)}
                  etiqueta="Qué lleva"
                  placeholder="Escribe o escanea, o déjalo en blanco si es a pedido"
                  detalle={(p) => clp(p.precio)}
                />
              </div>
              <div className="col-span-4 sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-gris" htmlFor={`encargo-cant-${i}`}>
                  Cuántos
                </label>
                {/* "0,5" es medio kilo: con un campo de texto suelto, la coma
                    dejaba el botón apagado sin decir por qué. */}
                <CampoCantidad
                  id={`encargo-cant-${i}`}
                  value={r.cantidad}
                  onChange={(valor) =>
                    setRenglones((prev) =>
                      prev.map((x, j) => (j === i ? { ...x, cantidad: valor } : x)),
                    )
                  }
                />
              </div>
              <div className="col-span-6 sm:col-span-3">
                <label className="mb-1 block text-xs font-medium text-gris" htmlFor={`encargo-precio-${i}`}>
                  Precio c/u ($)
                </label>
                {/* "15.000" son quince mil: con Number() quedaba en $15. */}
                <CampoPesos
                  id={`encargo-precio-${i}`}
                  value={r.precioUnitario}
                  onChange={(digitos) =>
                    setRenglones((prev) =>
                      prev.map((x, j) => (j === i ? { ...x, precioUnitario: digitos } : x)),
                    )
                  }
                  placeholder="0"
                />
              </div>
              <div className="col-span-2 text-right sm:col-span-1">
                {renglones.length > 1 && (
                  <Button
                    variant="ghost"
                    onClick={() => setRenglones((p) => p.filter((_, j) => j !== i))}
                    aria-label="Sacar este renglón"
                    title="Sacar este renglón"
                  >
                    ×
                  </Button>
                )}
              </div>
              <div className="col-span-12">
                <label className="mb-1 block text-xs font-medium text-gris" htmlFor={`encargo-desc-${i}`}>
                  Cómo lo quiere
                </label>
                <Input
                  id={`encargo-desc-${i}`}
                  value={r.descripcion}
                  onChange={(e) =>
                    setRenglones((prev) =>
                      prev.map((x, j) => (j === i ? { ...x, descripcion: e.target.value } : x)),
                    )
                  }
                  placeholder={r.productoId !== '' ? 'Si hace falta: 20 porciones, sin nueces' : 'Torta de mil hojas 20 porciones, sin nueces'}
                />
              </div>
            </div>
          ))}
          <Button variant="ghost" onClick={() => setRenglones((p) => [...p, { ...RENGLON_VACIO }])}>
            + Otra cosa
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Abono que deja">
            <CampoPesos value={senia} onChange={setSenia} placeholder="0" />
          </Field>
          <Field label="Con qué paga el abono">
            <Select value={medioPago} onChange={(e) => setMedioPago(e.target.value)}>
              <option value="efectivo">Efectivo</option>
              <option value="debito">Débito</option>
              <option value="credito">Crédito</option>
              <option value="transferencia">Transferencia</option>
            </Select>
          </Field>
        </div>

        <div className="flex justify-between rounded border border-linea px-4 py-3 text-sm">
          <span className="text-gris">Total del encargo</span>
          <span className="font-mono tabular-nums">{clp(total)}</span>
        </div>
        <div className="flex justify-between px-4 text-sm">
          <span className="text-gris">Queda debiendo</span>
          <span className="font-mono tabular-nums font-medium">{clp(saldo)}</span>
        </div>

        <Field label="Notas">
          <Input
            value={notas}
            onChange={(e) => setNotas(e.target.value)}
            placeholder="Feliz cumpleaños Sofía, retira la mamá"
          />
        </Field>

        {error !== null && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void guardar()} disabled={guardando || !completo}>
            {guardando ? 'Guardando' : 'Tomar encargo'}
          </Button>
        </div>
      </div>
      {caja.dialogo}
      {aAutorizar !== null && (
        <ClaveDelPrecioBajoLaLista
          pedido={aAutorizar}
          verbo="Autorizar y tomar"
          onClose={() => setAAutorizar(null)}
          onAutorizado={async (autorizacionId) => {
            setAAutorizar(null)
            autorizada.current = autorizacionId
            await guardar(autorizacionId)
          }}
        />
      )}
    </Modal>
  )
}

/** Lo que se le pide a `autorizar-descuento` por el precio de un encargo. */
type PedidoDeAutorizacion = { porcentaje: number; monto: number; sobre: string }

/**
 * EL PRECIO BAJO LA LISTA, CON LA CLAVE DE UN ADMINISTRADOR (hallazgo H5 del
 * 03-12-2026). Igual que el descuento sobre el tope en Vender: la autorización
 * la da `POST /mostrador/autorizar-descuento` y el encargo se reenvía con ella.
 * Si se cancela, el encargo no se guarda: el servidor ya lo había rechazado.
 */
function ClaveDelPrecioBajoLaLista({
  pedido,
  verbo,
  onClose,
  onAutorizado,
}: {
  pedido: PedidoDeAutorizacion
  verbo: string
  onClose: () => void
  /** `undefined` si el servidor es de antes y no devuelve el id. */
  onAutorizado: (autorizacionId: string | undefined) => Promise<void>
}) {
  return (
    <PedirClaveDeAdmin
      titulo="Este precio pide la clave de un administrador"
      verbo={verbo}
      onClose={onClose}
      onConfirmar={async (clave) => {
        const { autorizacionId } = await mostradorApi.autorizarDescuento({ clave, ...pedido })
        toast('Precio autorizado')
        await onAutorizado(autorizacionId)
      }}
    >
      <p>
        El precio queda {pedido.porcentaje.toLocaleString('es-CL')}% bajo la lista, más de lo que el cajero da solo.
        Pídele a quien administra que escriba su clave; queda anotado en la bitácora. Si cancelas, no se
        guarda nada.
      </p>
      <p className="mt-2 text-tinta">{pedido.sobre}</p>
    </PedirClaveDeAdmin>
  )
}

/**
 * SE LO LLEVA.
 *
 * Sale la boleta por el TOTAL, que es lo que vale la mercadería, y a la caja
 * entra solo el saldo: el abono ya había entrado el día que lo dejó.
 */
function FormularioRetiro({
  encargo,
  onClose,
  onRetirado,
}: {
  encargo: Encargo
  onClose: () => void
  onRetirado: (ventaId: string, medioPago: string) => void
}) {
  // LA MISMA REGLA DEL MOSTRADOR (revisión del 28-11): con el SII apagado sale
  // comprobante interno, no una "boleta sin folio" que el contador lee como del SII.
  const { config, user } = useAuth()
  const emiteConSii = (config?.modulosActivos ?? []).includes('fiscal')
  const esAdmin = user?.esAdmin === true
  const [tipoDocumento, setTipoDocumento] = useState<DocumentoDeVenta>(() => documentoPorDefecto(emiteConSii))
  /**
   * ENTREGAR SIN BOLETA CON CLAVE (H8 del 03-12-2026): con SII, el interno lo
   * autoriza un administrador con su clave, para este encargo. La autorización
   * vale para el documento elegido: si cambia, se borra.
   */
  const [autorizacion, setAutorizacion] = useState<string | null>(null)
  const [pidiendoClave, setPidiendoClave] = useState(false)
  const internoAMano = useRef(false)
  const permiso = { esAdmin, autorizacion }
  useEffect(() => {
    setTipoDocumento((actual) => documentoAlCambiarLaEmision(actual, emiteConSii, internoAMano.current))
  }, [emiteConSii])

  function elegirDocumento(documento: DocumentoDeVenta) {
    setAutorizacion(null)
    internoAMano.current = documento === 'ticket'
    setTipoDocumento(documento)
    if (pideClaveParaEntregarSinBoleta(documento, emiteConSii, { esAdmin, autorizacion: null })) setPidiendoClave(true)
  }
  const [medioPago, setMedioPago] = useState('efectivo')
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  // A qué cuenta entra lo resuelve el backend desde el medio (C1): acá no se
  // eligen cuentas.
  // EL SALDO DE LA BOLETA, NO EL DE LISTA (revisión del 28-11): con una promo
  // la boleta sale más barata y la caja espera menos. Si no se puede preguntar
  // (un servidor de antes), se cobra lo de lista, como siempre.
  const saldoQ = useFetch(() => encargosApi.saldoDelRetiro(encargo.id, tipoDocumento).catch(() => null), [tipoDocumento])
  const cobro = cobroDelRetiro(encargo, saldoQ.data ?? null)
  // Con la caja cerrada, cobrar el saldo pregunta como Vender (H6 del 03-12).
  const caja = useCajaCerradaEnEncargos(() => void retirar())

  async function retirar() {
    setGuardando(true)
    setError(null)
    try {
      const { ventaId, sobrante } = await encargosApi.retirar(
        encargo.id,
        caja.cuerpo(cuerpoDelRetiro(tipoDocumento, emiteConSii, permiso, medioPago)),
      )
      toast(avisoDelRetiro(sobrante, clp))
      onRetirado(ventaId, medioPago)
    } catch (e) {
      if (caja.preguntaSiEsLaCaja(e)) return
      if (detalleDelError(e).codigo === CODIGO_INTERNO_SIN_AUTORIZAR) {
        // Venció, ya se usó o no estaba: se pide la clave de nuevo ahí mismo.
        setAutorizacion(null)
        setPidiendoClave(true)
        return
      }
      setError(e instanceof Error ? e.message : 'No se pudo entregar el encargo')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Entregar el encargo">
      <div className="space-y-3">
        <div className="rounded border border-linea px-4 py-3 text-sm">
          <div className="flex justify-between">
            <span className="text-gris">Total del encargo</span>
            <span className="font-mono tabular-nums">{clp(encargo.total)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gris">Abono que ya dejó</span>
            <span className="font-mono tabular-nums">{clp(encargo.senia)}</span>
          </div>
          {cobro.boletaDistinta && (
            <div className="flex justify-between">
              <span className="text-gris">Con la promoción, la boleta sale en</span>
              <span className="font-mono tabular-nums">{clp(cobro.total)}</span>
            </div>
          )}
          <div className="mt-1 flex justify-between border-t border-linea pt-2">
            <span className="font-medium">Cobra ahora</span>
            <span className="font-mono tabular-nums font-medium">{saldoQ.loading ? 'Calculando' : clp(cobro.saldo)}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {emiteConSii ? (
            <Field label="Documento">
              <Select
                value={tipoDocumento}
                onChange={(e) => elegirDocumento(e.target.value as DocumentoDeVenta)}
              >
                {documentosDelRetiro(emiteConSii).map((d) => (
                  <option key={d} value={d}>
                    {nombreDelDocumentoDelRetiro(d, esAdmin)}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <Field label="Documento">
              <p className="py-2 text-sm text-gris">Comprobante interno: el negocio todavía no emite al SII.</p>
            </Field>
          )}
          <Field label="Con qué paga">
            <Select value={medioPago} onChange={(e) => setMedioPago(e.target.value)}>
              <option value="efectivo">Efectivo</option>
              <option value="debito">Débito</option>
              <option value="credito">Crédito</option>
              <option value="transferencia">Transferencia</option>
            </Select>
          </Field>
        </div>
        {emiteConSii && tipoDocumento === 'ticket' && (
          <p className="rounded-lg border border-alertalinea bg-alertabg px-3 py-2 text-sm text-alerta">
            {AVISO_ENTREGA_SIN_BOLETA}
          </p>
        )}
        <p className="text-xs text-grisclaro">
          El documento sale por el total. A la caja entra solo el saldo: el abono ya estaba adentro
          desde el día que lo dejó.
        </p>

        {error !== null && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void retirar()} disabled={guardando || saldoQ.loading}>
            {guardando ? 'Emitiendo' : saldoQ.loading ? 'Calculando el saldo' : `Cobrar ${clp(cobro.saldo)} y entregar`}
          </Button>
        </div>
      </div>
      {caja.dialogo}
      {pidiendoClave && (
        <PedirClaveDeAdmin
          titulo="Entregar sin boleta"
          verbo="Autorizar"
          onClose={() => {
            // Sin la clave no sale sin boleta: vuelve a boleta.
            setPidiendoClave(false)
            setAutorizacion(null)
            internoAMano.current = false
            setTipoDocumento('boleta')
          }}
          onConfirmar={async (clave) => {
            const { autorizacionId } = await mostradorApi.autorizarInterno(clave)
            setAutorizacion(autorizacionId)
            setPidiendoClave(false)
          }}
        >
          <p>
            Este negocio emite sus boletas con el SII. Entregar el encargo con comprobante interno, sin boleta, lo
            autoriza quien administra con su clave, para este encargo; queda anotado en la bitácora.
          </p>
        </PedirClaveDeAdmin>
      )}
    </Modal>
  )
}

const NOMBRE_MEDIO: Record<string, string> = {
  efectivo: 'Efectivo',
  debito: 'Débito',
  credito: 'Crédito',
  transferencia: 'Transferencia',
}

/**
 * ANULAR PREGUNTA POR EL ABONO (24-10-2026). Antes el abono quedaba en la caja
 * y, si el comerciante se lo devolvía al cliente, tenía que sacarlo a mano con
 * un retiro o el arqueo le sobraba. Ahora se pregunta "¿Le devolviste el
 * abono?": si sí, sale de la caja solo; si no, el negocio se queda con él y
 * queda como plata que entró. Sin elegir, no se puede anular.
 */
function ConfirmarAnulacion({
  encargo,
  nombre,
  onClose,
  onAnulado,
  onTerminarEntrega,
}: {
  encargo: Encargo
  nombre: string
  onClose: () => void
  onAnulado: () => void
  /** La boleta del encargo ya salió: se abre el retiro para terminar la entrega. */
  onTerminarEntrega: () => void
}) {
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** El servidor dijo que su boleta ya salió (H2 del 03-12): no se anula, se termina la entrega. */
  const [conBoletaEmitida, setConBoletaEmitida] = useState(false)
  /** `null` mientras no elige: con abono, hay que decir qué pasó con la plata. */
  const [devolvio, setDevolvio] = useState<boolean | null>(null)
  /** Con qué se devuelve lo que no se sabe con qué entró (los de antes del 23-10). */
  const [medioPago, setMedioPago] = useState('efectivo')
  const [clave, setClave] = useState('')
  const { user } = useAuth()
  const conAbono = encargo.senia > 0

  const anulacion = anulacionDelEncargo(encargo.senia, devolvio, clp, {
    abonoSinMedio: encargo.abonoSinMedio,
    medioPago,
    esAdmin: user?.esAdmin === true,
    clave,
  })

  async function anular() {
    if (!anulacion.puedeAnular) return
    setGuardando(true)
    setError(null)
    try {
      await encargosApi.anular(encargo.id, anulacion.decision)
      toast(anulacion.mensaje)
      onAnulado()
    } catch (e) {
      // La clave no queda escrita: si falló, se tipea de nuevo.
      setClave('')
      setConBoletaEmitida(detalleDelError(e).codigo === CODIGO_ENCARGO_CON_BOLETA_EMITIDA)
      setError(e instanceof Error ? e.message : 'No se pudo anular el encargo')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`Anular el encargo de ${nombre}`}>
      <div className="space-y-3">
        {conAbono ? (
          <fieldset className="space-y-2">
            <legend className="mb-1 text-sm">
              Dejó un abono de <span className="font-medium">{clp(encargo.senia)}</span>. ¿Le devolviste el abono?
            </legend>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-linea px-3 py-2.5 text-sm">
              <input
                type="radio"
                name="devolvio"
                checked={devolvio === true}
                onChange={() => setDevolvio(true)}
                className="mt-0.5 h-5 w-5 accent-acento"
              />
              <span>
                <span className="font-medium">Sí, se lo devolví</span>
                <span className="block text-gris">Los {clp(encargo.senia)} salen de la caja solos.</span>
              </span>
            </label>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-linea px-3 py-2.5 text-sm">
              <input
                type="radio"
                name="devolvio"
                checked={devolvio === false}
                onChange={() => setDevolvio(false)}
                className="mt-0.5 h-5 w-5 accent-acento"
              />
              <span>
                <span className="font-medium">No, me quedo con el abono</span>
                <span className="block text-gris">Queda en la caja como plata que entró.</span>
              </span>
            </label>
          </fieldset>
        ) : (
          <p className="text-sm text-gris">No dejó abono, así que no hay plata que devolver.</p>
        )}
        {anulacion.preguntaElMedio && (
          <Field label={`¿Con qué le devolviste ${clp(encargo.abonoSinMedio ?? 0)}?`}>
            <Select value={medioPago} onChange={(e) => setMedioPago(e.target.value)}>
              <option value="efectivo">Efectivo</option>
              <option value="transferencia">Transferencia</option>
              <option value="debito">Débito</option>
              <option value="credito">Crédito</option>
            </Select>
          </Field>
        )}
        {anulacion.pideClave && (
          <div data-analitica-ocultar>
            <Field label="Clave de administrador">
              <Input
                type="password"
                // La clave del jefe en el equipo del cajero: que el navegador no la guarde.
                autoComplete="off"
                value={clave}
                onChange={(e) => setClave(e.target.value)}
                placeholder="La de un administrador del negocio"
              />
            </Field>
            <p className="mt-1 text-xs text-gris">Devolver el abono saca plata de la caja: lo autoriza un administrador.</p>
          </div>
        )}
        {error !== null && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>
            No anular
          </Button>
          {conBoletaEmitida ? (
            <Button onClick={onTerminarEntrega}>Terminar la entrega</Button>
          ) : (
            <Button variant="danger" onClick={() => void anular()} disabled={guardando || !anulacion.puedeAnular}>
              {guardando ? 'Anulando' : 'Anular encargo'}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}

/** "VUELVO EL JUEVES CON OTROS DIEZ MIL": suma un abono a lo que ya dejó. */
function FormularioAbono({
  encargo,
  nombre,
  onClose,
  onAbonado,
}: {
  encargo: Encargo
  nombre: string
  onClose: () => void
  onAbonado: () => void
}) {
  const [monto, setMonto] = useState('')
  const [medioPago, setMedioPago] = useState('efectivo')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const intento = useRef<IntentoDeGuardado | null>(null)
  const pesos = pesosDe(monto)
  const sePasa = pesos > encargo.saldo
  // Con la caja cerrada, el abono pregunta como Vender (H6 del 03-12).
  const caja = useCajaCerradaEnEncargos(() => void abonar())

  async function abonar() {
    setGuardando(true)
    setError(null)
    try {
      const datos = { monto: pesos, medioPago }
      // La clave del intento: el reintento por señal cortada no suma el abono dos veces.
      intento.current = intentoPara(intento.current, { id: encargo.id, ...datos }, 'abono')
      const r = await encargosApi.abonar(encargo.id, caja.cuerpo(datos), intento.current.clave)
      toast(r.saldo > 0 ? `Abono anotado. Falta ${clp(r.saldo)}.` : 'Abono anotado. Ya está pagado entero.')
      onAbonado()
    } catch (e) {
      if (caja.preguntaSiEsLaCaja(e)) return
      setError(e instanceof Error ? e.message : 'No se pudo anotar el abono')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`Otro abono de ${nombre}`}>
      <div className="space-y-3">
        <div className="rounded border border-linea px-4 py-3 text-sm">
          <div className="flex justify-between">
            <span className="text-gris">Ya dejó</span>
            <span className="font-mono tabular-nums">{clp(encargo.senia)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-gris">Falta</span>
            <span className="font-mono tabular-nums font-medium">{clp(encargo.saldo)}</span>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Cuánto deja ahora">
            <CampoPesos mayorQueCero autoFocus value={monto} onChange={setMonto} placeholder={pesosParaEscribir(encargo.saldo)} />
          </Field>
          <Field label="Con qué paga">
            <Select value={medioPago} onChange={(e) => setMedioPago(e.target.value)}>
              <option value="efectivo">Efectivo</option>
              <option value="debito">Débito</option>
              <option value="credito">Crédito</option>
              <option value="transferencia">Transferencia</option>
            </Select>
          </Field>
        </div>
        {sePasa && (
          <p className="text-sm text-error">Es más de lo que falta: le quedan {clp(encargo.saldo)} por pagar.</p>
        )}
        {error !== null && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void abonar()} disabled={guardando || pesos <= 0 || sePasa}>
            {guardando ? 'Anotando' : pesos > 0 ? `Anotar abono de ${clp(pesos)}` : 'Anotar abono'}
          </Button>
        </div>
      </div>
      {caja.dialogo}
    </Modal>
  )
}
