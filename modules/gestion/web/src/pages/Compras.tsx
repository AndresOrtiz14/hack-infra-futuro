import { Link } from 'react-router-dom'
import { useMemo, useRef, useState } from 'react'
import { AcuseDeRecibo } from '../components/AcuseDeRecibo'
import { AnotarCompra, type PagoQueFalta } from '../components/AnotarCompra'
import { sinPuntoFinal } from '../lib/pagar-al-anotar'
import { RevisarFacturasDelXml, type FacturaEnCola } from '../components/FacturaDesdeXml'
import { CasillaDeFacturas } from '../components/CasillaDeFacturas'
import { FotosDeFacturas } from '../components/FotosDeFacturas'
import { FacturasRecibidasDelSii } from '../components/FacturasRecibidasDelSii'
import { avisoDelArchivo, enBase64 } from '../lib/factura-desde-xml'
import {
  comprasApi,
  proveedoresApi,
  type FacturaCompra,
  type Proveedor,
  type RecepcionDeFactura,
} from '../api/proveedores'
import { PedirClaveDeAdmin } from '../components/PedirClaveDeAdmin'
import { nuevaClaveDeIntento } from '../api/clave-de-intento'
import { cajaApi, type Cuenta, type DestinoPorMedio } from '../api/caja'
import { cuentaParaMedio, cuentasParaPagar, ordenarCuentas, saldoNegativoTrasPagar } from '../lib/cuenta-sugerida'
import { useFetch } from '../lib/useFetch'
import { toast } from '../lib/toast'
import { clp, fecha, hoyLocal } from '../lib/format'
import {
  PARA_ANULAR_UNA_COMPRA,
  avisoAntesDeAnular,
  etiquetaDeDocumento,
  lecturaDeCompra,
  lecturaDelVencimiento,
  conOtrosImpuestos,
  porPagar,
  sumaDeCompras,
} from '../lib/estado-de-compra'
import { nombreDelProveedor, opcionesParaMirarFacturas, separarQuitados } from '../lib/proveedores-quitados'
import { rotuloDeCuenta } from '../lib/rotulo-de-cuenta'
import { AvisoConsolidado } from '../components/SelectorSucursal'
import {
  Badge,
  Button,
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

const MEDIOS = [
  { codigo: 'efectivo', label: 'Efectivo' },
  { codigo: 'transferencia', label: 'Transferencia' },
  { codigo: 'tarjeta', label: 'Tarjeta' },
  { codigo: 'cheque', label: 'Cheque' },
]

/**
 * Las facturas que te pasan los proveedores.
 *
 * Registrarla hace DOS cosas a la vez, y por eso vale la pena: ingresa la
 * mercadería al stock del local donde estás parado, y deja la deuda anotada
 * hasta que la pagues. Antes había que cargar la entrada de stock a mano y
 * acordarse de la deuda aparte.
 */
export function Compras() {
  /**
   * DE QUIÉN SE ESTÁN MIRANDO LAS FACTURAS.
   *
   * Vacío = las pendientes de pago de todos, que es lo que esta pantalla mostró
   * siempre y lo que se quiere ver a diario. Con un proveedor elegido se ven
   * TODAS las suyas, pagadas incluidas.
   *
   * No es un capricho de filtro: sin esto, la factura que se paga el mismo día
   * que se carga desaparecía de la única lista que hay, y con ella el botón
   * para ver qué entró al inventario y el reintento de lo que quedó afuera. El
   * faltante de stock quedaba sin explicación y sin arreglo.
   */
  /** La compra que se está por anular, mientras se espera la clave del administrador. */
  const [anulando, setAnulando] = useState<FacturaCompra | null>(null)
  const [verDe, setVerDe] = useState('')
  const facturasQ = useFetch<FacturaCompra[]>(
    () => comprasApi.facturas(verDe === '' ? undefined : verDe),
    [verDe],
  )
  /**
   * Con los quitados: la factura pendiente de un proveedor que se sacó de la
   * lista seguía ahí, pero decía solo "Proveedor". A quién se le carga una
   * factura nueva siguen siendo solo los de la lista (`enLista`).
   */
  const proveedoresQ = useFetch<Proveedor[]>(() => proveedoresApi.listar({ incluirQuitados: true }))
  const { enLista } = useMemo(() => separarQuitados(proveedoresQ.data ?? []), [proveedoresQ.data])
  const [nueva, setNueva] = useState(false)
  const [pagando, setPagando] = useState<FacturaCompra | null>(null)
  /** La factura a la que se le está poniendo o corrigiendo la fecha de vencimiento. */
  const [venciendo, setVenciendo] = useState<FacturaCompra | null>(null)
  /**
   * QUÉ ENTRÓ DE UNA FACTURA YA CARGADA.
   *
   * El aviso del momento no alcanza: el que carga veinte facturas seguidas un
   * lunes no va a resolver los pendientes ahí mismo, y sin poder volver el
   * acuse serviría una sola vez. La respuesta sale del kardex, así que también
   * contesta bien para las facturas cargadas antes de que esto existiera.
   */
  const [mirandoRecepcion, setMirandoRecepcion] = useState<RecepcionDeFactura | null>(null)
  /** "Qué entró al stock" desde la lista, o "La compra quedó anotada" al terminar de anotarla. */
  const [tituloRecepcion, setTituloRecepcion] = useState('Qué entró al stock')
  /**
   * EL PAGO QUE NO SE PUDO ANOTAR AL ANOTAR LA COMPRA.
   *
   * La compra quedó anotada y la deuda es real; lo que falló fue el pago. Se
   * dice arriba de la lista, a la vista, y se ofrece reintentarlo con la MISMA
   * clave: si el pago sí había llegado y solo se perdió la respuesta, el
   * servidor lo reconoce y no paga dos veces.
   */
  const [faltaPagar, setFaltaPagar] = useState<PagoQueFalta | null>(null)
  const [reintentandoPago, setReintentandoPago] = useState(false)

  /**
   * LA FACTURA DESDE EL XML QUE MANDA EL PROVEEDOR.
   *
   * Se pueden elegir varios archivos de una vez: el que carga las facturas de
   * la semana las sube todas juntas y las revisa una detrás de otra. No hace
   * falta tener al proveedor cargado: si no está, se agrega con los datos de
   * la factura.
   */
  const archivosRef = useRef<HTMLInputElement>(null)
  const [leyendo, setLeyendo] = useState(false)
  const [cola, setCola] = useState<FacturaEnCola[]>([])
  /** Para volver a pedir la bandeja de la casilla al terminar de revisar. */
  const [recargaDeLaCasilla, setRecargaDeLaCasilla] = useState(0)

  async function leerArchivos(archivos: FileList | null) {
    if (archivos === null || archivos.length === 0) return
    setLeyendo(true)
    const leidas: FacturaEnCola[] = []
    for (const archivo of Array.from(archivos)) {
      const aviso = avisoDelArchivo(archivo.name)
      if (aviso !== null) {
        toast(aviso, 'error')
        continue
      }
      try {
        const contenido = enBase64(new Uint8Array(await archivo.arrayBuffer()))
        const { facturas: delArchivo } = await comprasApi.leerXml(contenido)
        for (const factura of delArchivo) leidas.push({ archivo: contenido, nombreArchivo: archivo.name, factura })
      } catch (e) {
        toast(`${archivo.name}: ${e instanceof Error ? e.message : 'no se pudo leer'}`, 'error')
      }
    }
    setLeyendo(false)
    if (archivosRef.current !== null) archivosRef.current.value = ''
    setCola(leidas)
  }

  async function reintentarPago(pago: PagoQueFalta) {
    setReintentandoPago(true)
    try {
      const r = await comprasApi.abonar(pago.facturaId, {
        cuentaId: pago.cuentaId,
        medioPago: pago.medioPago,
        monto: pago.total,
        claveIdempotencia: pago.clave,
      })
      toast(r.yaEstaba ? 'Ese pago ya estaba anotado: la compra está pagada' : 'Compra pagada')
      setFaltaPagar(null)
      facturasQ.reload()
    } catch (e) {
      setFaltaPagar({ ...pago, motivo: e instanceof Error ? e.message : 'no se pudo conectar' })
    } finally {
      setReintentandoPago(false)
    }
  }

  async function verQueEntro(factura: FacturaCompra) {
    try {
      setTituloRecepcion('Qué entró al stock')
      setMirandoRecepcion(await comprasApi.recepcion(factura.id))
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo consultar', 'error')
    }
  }

  const nombreProveedor = (id: string) => nombreDelProveedor(proveedoresQ.data ?? [], id)

  const facturas = facturasQ.data ?? []
  // "Por pagar" es lo que FALTA (lo abonado ya salió); con un proveedor
  // elegido se suman los totales de todas sus compras.
  const aPagar = verDe === '' ? porPagar(facturas) : sumaDeCompras(facturas)
  const hoy = hoyLocal()

  /**
   * ANULAR PIDE LA CLAVE DE UN ADMINISTRADOR (revisión del 28-11-2026): saca
   * del stock lo que la compra metió, revierte el costo y borra la deuda, de una
   * compra de cualquier fecha. El aviso de lo que pasa va en el mismo cuadro.
   */
  function anular(factura: FacturaCompra) {
    setAnulando(factura)
  }

  // EL SELECTOR DE ARCHIVOS ES EL MISMO EN LAS DOS VISTAS, primero y en el
  // mismo lugar, para que React no lo cambie por otro: "Subir XML de la
  // factura" desde la pantalla de anotar lo abre y vuelve a la lista, y si el
  // campo se reemplazara en ese cambio, el archivo elegido llegaría a uno que
  // ya no está y no pasaría nada.
  const entradaXml = (
    <input
      ref={archivosRef}
      type="file"
      accept=".xml,application/xml,text/xml"
      multiple
      className="hidden"
      aria-label="Archivos XML de facturas de proveedor"
      onChange={(e) => void leerArchivos(e.target.files)}
    />
  )

  if (nueva) {
    return (
      <div>
        {entradaXml}
        <AnotarCompra
          proveedores={enLista}
          // Mirando las compras de un proveedor, la nueva es de ese; si no, el
          // campo viene vacío y hay que elegirlo.
          proveedorConocido={verDe}
          onVolver={() => setNueva(false)}
          onSubirXml={() => {
            setNueva(false)
            archivosRef.current?.click()
          }}
          leyendoXml={leyendo}
          onAnotada={({ recepcion, faltaPagar: pagoQueFalta }) => {
            setNueva(false)
            setFaltaPagar(pagoQueFalta)
            // LO QUE QUEDÓ AFUERA, ANTES DE SOLTAR LA PANTALLA. La compra ya
            // está registrada; lo que falta es que quien la cargó se entere de
            // que parte de la mercadería no está en el inventario.
            if (recepcion !== null) {
              setTituloRecepcion('La compra quedó anotada')
              setMirandoRecepcion(recepcion)
            }
            facturasQ.reload()
          }}
        />
      </div>
    )
  }

  return (
    <div>
      {entradaXml}
      <PageHeader
        title="Compras"
        subtitle="Lo que le debes a tus proveedores. Anotar la compra suma la mercadería al stock."
        action={
          <div
            data-recorrido="compras-registrar"
            data-ph-capture-attribute-elemento="compras-registrar"
            className="flex flex-wrap gap-2"
          >
            {/* Sin proveedores también: se crea ahí mismo (#117). */}
            <Button variant="ghost" onClick={() => setNueva(true)}>
              Anotar compra
            </Button>
            <Button onClick={() => archivosRef.current?.click()} disabled={leyendo}>
              {leyendo ? 'Leyendo' : 'Subir XML de la factura'}
            </Button>
          </div>
        }
      />

      <AvisoConsolidado accion="anotar una compra" />

      {faltaPagar !== null && (
        <div role="alert" className="mb-4 rounded-lg border border-errorlinea bg-errorbg px-4 py-3 text-sm">
          <p className="font-medium text-error">
            La compra {faltaPagar.etiqueta} quedó anotada, pero falta pagarla.
          </p>
          <p className="mt-1 text-gris">
            El pago {faltaPagar.medioPago === 'efectivo' ? 'en efectivo' : 'por transferencia'} de{' '}
            {clp(faltaPagar.total)} no se pudo anotar: {sinPuntoFinal(faltaPagar.motivo)}. Reintentarlo no paga dos
            veces; o págala después desde la lista, con Pagar.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button onClick={() => void reintentarPago(faltaPagar)} disabled={reintentandoPago}>
              {reintentandoPago ? 'Pagando' : 'Reintentar el pago'}
            </Button>
            <Button variant="ghost" onClick={() => setFaltaPagar(null)}>
              La pago después
            </Button>
          </div>
        </div>
      )}

      <CasillaDeFacturas recarga={recargaDeLaCasilla} onRevisar={setCola} />
      <FotosDeFacturas recarga={recargaDeLaCasilla} onRevisar={setCola} />
      <FacturasRecibidasDelSii />

      {proveedoresQ.data !== null && enLista.length === 0 && (
        <div className="mb-4 rounded-lg border border-linea bg-white px-4 py-3 text-sm text-gris">
          Todavía no tienes proveedores. Al anotar una compra lo creas ahí mismo, o en{' '}
          <Link to="/proveedores" className="font-medium text-acento underline">
            Proveedores
          </Link>
          . Si subes el XML de la factura, el proveedor se agrega solo.
        </div>
      )}

      {(proveedoresQ.data ?? []).length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <span className="text-sm text-gris">Mostrar</span>
          <div className="min-w-[240px]">
            <Select
              value={verDe}
              onChange={(e) => setVerDe(e.target.value)}
              aria-label="Qué compras mostrar"
            >
              <option value="">Las pendientes de pago</option>
              {opcionesParaMirarFacturas(proveedoresQ.data ?? []).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.texto}
                </option>
              ))}
            </Select>
          </div>
        </div>
      )}

      <Card className="mb-4 p-5">
        <div className="text-sm text-gris">{verDe === '' ? 'Por pagar' : 'Suman'}</div>
        <div className="font-mono tabular-nums text-2xl font-medium">{clp(aPagar)}</div>
        <div className="mt-1 text-xs text-gris">
          {facturas.length === 1 ? '1 compra' : `${facturas.length} compras`}
          {verDe === '' ? (facturas.length === 1 ? ' pendiente' : ' pendientes') : ''}
        </div>
      </Card>

      {facturasQ.loading && <Loading />}
      {facturasQ.error !== null && <ErrorBox message={facturasQ.error} />}

      {facturasQ.data !== null && facturas.length === 0 && (
        <EmptyState
          message={
            verDe === ''
              ? 'No tienes compras pendientes de pago.'
              : 'Ese proveedor no tiene compras anotadas.'
          }
          // Sin proveedores también se anota: el proveedor se crea al anotar (#117).
          hint={
            verDe === ''
              ? 'Cuando te llegue una factura de un proveedor, sube el XML que viene en el correo o anótala a mano, y acá ves lo que le debes.'
              : undefined
          }
          accion={verDe === '' ? { texto: 'Anotar compra', onClick: () => setNueva(true) } : undefined}
        />
      )}

      {facturas.length > 0 && (
        <Card sinBorde className="overflow-x-auto">
          {/* EN EL CELULAR, UNA TARJETA POR FACTURA. La tabla se cortaba: la fecha
              quedaba en tres líneas y los montos y los botones, fuera. */}
          <ul className="divide-y divide-linea md:hidden">
            {facturas.map((f) => {
              const lectura = lecturaDeCompra(f.estado, f.abonado ?? 0)
              return (
                <li key={f.id} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-medium">{etiquetaDeDocumento(f)}</div>
                      <div className="text-sm">{nombreProveedor(f.proveedorId)}</div>
                      <div className="mt-0.5 text-xs text-gris">
                        {fecha(f.fecha)}
                        {!f.daCreditoFiscal && ' · no da crédito fiscal'}
                      </div>
                      <SaldoYVencimiento factura={f} hoy={hoy} onVencimiento={() => setVenciendo(f)} />
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="font-mono text-base font-medium tabular-nums">
                        {f.tipoDocumento === 'nota_credito' ? '−' : ''}
                        {clp(f.total)}
                      </span>
                      {(f.otrosImpuestos ?? 0) !== 0 && (
                        <span className="text-xs text-gris">{conOtrosImpuestos(f)}</span>
                      )}
                      <Badge tone={lectura.tono}>{f.estado}</Badge>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {f.tipoDocumento !== 'nota_credito' && (
                      <Button variant="ghost" onClick={() => void verQueEntro(f)}>
                        Qué entró
                      </Button>
                    )}
                    {lectura.sePuedePagar && (
                      <Button variant="ghost" onClick={() => setPagando(f)}>
                        Pagar
                      </Button>
                    )}
                    {lectura.sePuedeAnular && (
                      <Button variant="danger" onClick={() => void anular(f)}>
                        Anular
                      </Button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
          <table className="hidden w-full text-sm md:table">
            <thead className="border-b border-linea bg-bgsoft/70 text-left text-xs font-medium uppercase tracking-[0.06em] text-grisclaro">
              <tr>
                <th className="px-4 py-3 font-medium">Documento</th>
                <th className="px-4 py-3 font-medium">Proveedor</th>
                <th className="px-4 py-3 font-medium">Fecha</th>
                <th className="px-4 py-3 text-right font-medium">Neto</th>
                <th className="px-4 py-3 text-right font-medium">IVA</th>
                <th className="px-4 py-3 text-right font-medium">Total</th>
                <th className="px-4 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-linea">
              {facturas.map((f) => {
                const lectura = lecturaDeCompra(f.estado, f.abonado ?? 0)
                return (
                  <tr key={f.id} className="transition-colors hover:bg-bgsoft">
                    <td className="px-4 py-3 font-medium">
                      {etiquetaDeDocumento(f)}
                      {/* SIN CRÉDITO FISCAL, dicho en la fila. Lo que se compró
                          sin factura no va al libro, y el que carga la compra
                          tiene que verlo ahí y no descubrirlo con el contador. */}
                      {!f.daCreditoFiscal && (
                        <div className="text-xs text-gris">no da crédito fiscal</div>
                      )}
                      <SaldoYVencimiento factura={f} hoy={hoy} onVencimiento={() => setVenciendo(f)} />
                    </td>
                    <td className="px-4 py-3">{nombreProveedor(f.proveedorId)}</td>
                    {/* En una línea: "12-09-2026" se partía en dos. */}
                    <td className="whitespace-nowrap px-4 py-3">{fecha(f.fecha)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{clp(f.neto)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{clp(f.iva)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-medium">
                      {f.tipoDocumento === 'nota_credito' ? '−' : ''}
                      {clp(f.total)}
                      {/* Neto más IVA no da el total cuando la factura cobra el
                          impuesto a las bebidas: se dice para que cuadre a la vista. */}
                      {(f.otrosImpuestos ?? 0) !== 0 && (
                        <div className="text-xs font-normal text-gris">{conOtrosImpuestos(f)}</div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <Badge tone={lectura.tono}>{f.estado}</Badge>{' '}
                      {f.tipoDocumento !== 'nota_credito' && (
                        <Button variant="ghost" onClick={() => void verQueEntro(f)}>
                          Qué entró
                        </Button>
                      )}
                      {/* Pagar y anular, solo en la pendiente: la pagada ofrecía
                          pagarse de nuevo y el servidor contestaba con un error. */}
                      {lectura.sePuedePagar && (
                        <>
                          {' '}
                          <Button variant="ghost" onClick={() => setPagando(f)}>
                            Pagar
                          </Button>
                        </>
                      )}
                      {lectura.sePuedeAnular && (
                        <>
                          {' '}
                          <Button variant="danger" className="ml-1" onClick={() => void anular(f)}>
                            Anular
                          </Button>
                        </>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </Card>
      )}

      {cola.length > 0 && (
        <RevisarFacturasDelXml
          cola={cola}
          onTerminar={(cargadas) => {
            setCola([])
            setRecargaDeLaCasilla((n) => n + 1)
            if (cargadas > 0) {
              void proveedoresQ.reload()
              facturasQ.reload()
            }
          }}
        />
      )}

      {pagando !== null && (
        <FormularioPago
          factura={pagando}
          onClose={() => setPagando(null)}
          onPagado={() => {
            setPagando(null)
            facturasQ.reload()
          }}
        />
      )}
      {venciendo !== null && (
        <FormularioVencimiento
          factura={venciendo}
          onClose={() => setVenciendo(null)}
          onGuardado={() => {
            setVenciendo(null)
            facturasQ.reload()
          }}
        />
      )}
      {mirandoRecepcion !== null && (
        <AcuseDeRecibo
          recepcion={mirandoRecepcion}
          titulo={tituloRecepcion}
          onCambio={setMirandoRecepcion}
          onCerrar={() => setMirandoRecepcion(null)}
        />
      )}
      {anulando !== null && (
        <PedirClaveDeAdmin
          titulo="Anular esta compra"
          verbo="Anular"
          onClose={() => setAnulando(null)}
          onConfirmar={async (clave) => {
            await comprasApi.anular(anulando.id, clave)
            setAnulando(null)
            toast('Compra anulada')
            facturasQ.reload()
          }}
        >
          <p>{avisoAntesDeAnular(etiquetaDeDocumento(anulando))}</p>
          <p className="mt-2">{PARA_ANULAR_UNA_COMPRA}</p>
        </PedirClaveDeAdmin>
      )}
    </div>
  )
}

/**
 * LO QUE FALTA Y CUÁNDO VENCE, en la fila de la compra pendiente. El
 * vencimiento es un botón: se pone o se corrige ahí mismo.
 */
function SaldoYVencimiento({
  factura,
  hoy,
  onVencimiento,
}: {
  factura: FacturaCompra
  hoy: string
  onVencimiento: () => void
}) {
  if (factura.estado !== 'pendiente') return null
  const vence = lecturaDelVencimiento(factura.fechaVencimiento, hoy)
  const abonado = factura.abonado ?? 0
  return (
    <div className="mt-0.5 text-xs font-normal">
      {abonado > 0 && (
        <div className="whitespace-nowrap text-gris">
          Abonado {clp(abonado)} · falta{' '}
          <span className="font-mono tabular-nums text-tinta">{clp(factura.saldo ?? factura.total - abonado)}</span>
        </div>
      )}
      <button
        type="button"
        onClick={onVencimiento}
        className={`inline-flex min-h-8 items-center whitespace-nowrap underline ${
          vence === null ? 'text-acento' : vence.tono === 'error' ? 'font-medium text-error' : vence.tono === 'alerta' ? 'text-alerta' : 'text-gris'
        }`}
      >
        {vence === null ? 'Anotar cuándo vence' : vence.texto}
      </button>
    </div>
  )
}

/** Pone, corrige o quita la fecha de vencimiento de una compra. */
function FormularioVencimiento({
  factura,
  onClose,
  onGuardado,
}: {
  factura: FacturaCompra
  onClose: () => void
  onGuardado: () => void
}) {
  const [vence, setVence] = useState(factura.fechaVencimiento ?? '')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function guardar(valor: string | null) {
    setGuardando(true)
    setError(null)
    try {
      await comprasApi.cambiarVencimiento(factura.id, valor)
      toast(valor === null ? 'Se quitó el vencimiento' : 'Vencimiento anotado')
      onGuardado()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar el vencimiento')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`Vencimiento de ${etiquetaDeDocumento(factura)}`}>
      <div className="space-y-3">
        <Field label="Hay que pagarla hasta el">
          <Input type="date" value={vence} onChange={(e) => setVence(e.target.value)} />
        </Field>
        <p className="text-xs text-gris">
          Con la fecha anotada, Proveedores te dice lo que vence esta semana y lo que ya se pasó.
        </p>
        {error !== null && <ErrorBox message={error} />}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          {factura.fechaVencimiento && (
            <Button variant="ghost" onClick={() => void guardar(null)} disabled={guardando}>
              Quitar la fecha
            </Button>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void guardar(vence)} disabled={guardando || vence === ''}>
            {guardando ? 'Guardando' : 'Guardar'}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/**
 * PAGAR O ABONAR. Se paga lo que falta, o una parte: el distribuidor que cobra
 * la factura en tres semanas recibe tres abonos, y cada uno sale de la caja el
 * día que se pagó. Lo que se escribe nace con lo que falta, así el pago entero
 * sigue siendo un solo toque.
 */
function FormularioPago({
  factura,
  onClose,
  onPagado,
}: {
  factura: FacturaCompra
  onClose: () => void
  onPagado: () => void
}) {
  const cuentasQ = useFetch<Cuenta[]>(() => cajaApi.cuentas())
  const destinosQ = useFetch<DestinoPorMedio[]>(() => cajaApi.destinoPorMedio())
  const cuentas = cuentasParaPagar(ordenarCuentas((cuentasQ.data ?? []).filter((c) => c.activa)))
  const [cuentaId, setCuentaId] = useState('')
  const [medioPago, setMedioPago] = useState('transferencia')
  const [error, setError] = useState<string | null>(null)
  const [pagando, setPagando] = useState(false)
  const abonado = factura.abonado ?? 0
  const falta = factura.saldo ?? factura.total - abonado
  const [monto, setMonto] = useState(String(falta))
  /** La identidad de este pago mientras la ventana siga abierta: el reintento no paga dos veces. */
  const [clave] = useState(() => nuevaClaveDeIntento('abono'))
  const aPagar = Number(monto)
  const esParcial = Number.isFinite(aPagar) && aPagar > 0 && aPagar < falta

  // Mientras la persona no elija, la cuenta sigue al medio: por transferencia
  // el Banco, en efectivo la Caja. Antes era la primera que llegaba.
  const sugerida = cuentaParaMedio(cuentas, destinosQ.data, medioPago, 'sale')
  const elegida = cuentaId === '' ? (sugerida?.id ?? '') : cuentaId
  const cuentaElegida = cuentas.find((c) => c.id === elegida)
  const quedaEn = saldoNegativoTrasPagar(cuentaElegida, Number.isFinite(aPagar) ? aPagar : falta)
  const avisoDelMonto =
    monto.trim() === '' || !Number.isFinite(aPagar) || aPagar <= 0
      ? 'Escribe cuánto pagas ahora.'
      : aPagar > falta
        ? `Es más de lo que falta: lo que se debe son ${clp(falta)}.`
        : null

  async function pagar() {
    if (avisoDelMonto !== null) return
    setPagando(true)
    setError(null)
    try {
      // El pago entero de una factura sin abonos sigue yendo por "pagar", que
      // es lo que entiende también el servidor de antes del 19-10.
      if (!esParcial && abonado === 0) {
        await comprasApi.pagar(factura.id, { cuentaId: elegida, medioPago })
        toast('Compra pagada')
      } else {
        const r = await comprasApi.abonar(factura.id, { cuentaId: elegida, medioPago, monto: aPagar, claveIdempotencia: clave })
        toast(r.yaEstaba ? 'Ese abono ya estaba anotado' : r.saldo === 0 ? 'Compra pagada' : `Abono anotado: faltan ${clp(r.saldo)}`)
      }
      onPagado()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo pagar')
    } finally {
      setPagando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`Pagar ${etiquetaDeDocumento(factura)}`}>
      <div className="space-y-3">
        <div className="rounded-lg border border-linea bg-bgsoft px-4 py-3">
          <div className="text-sm text-gris">{abonado > 0 ? 'Falta pagar' : 'Total a pagar'}</div>
          <div className="font-mono tabular-nums text-xl font-medium">{clp(falta)}</div>
          {abonado > 0 && (
            <div className="mt-0.5 text-xs text-gris">
              De {clp(factura.total)}; ya abonaste {clp(abonado)}.
            </div>
          )}
        </div>
        {cuentasQ.loading && <Loading />}
        {cuentas.length === 0 && !cuentasQ.loading && (
          <ErrorBox message="No tienes ninguna cuenta activa desde la que pagar. Crea una en Caja." />
        )}
        <Field label="Cuánto pagas ahora">
          <CampoPesos value={monto} onChange={setMonto} mayorQueCero />
          <p className="mt-1 text-xs text-gris">
            Si pagas una parte, queda como abono y la factura sigue pendiente por lo que falta.
          </p>
        </Field>
        {avisoDelMonto !== null && monto.trim() !== '' && (
          <p role="alert" className="text-sm text-error">
            {avisoDelMonto}
          </p>
        )}
        <Field label="Desde qué cuenta">
          <Select value={elegida} onChange={(e) => setCuentaId(e.target.value)}>
            {cuentas.map((c) => (
              <option key={c.id} value={c.id}>
                {rotuloDeCuenta(c)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Cómo pagaste">
          <Select value={medioPago} onChange={(e) => setMedioPago(e.target.value)}>
            {MEDIOS.map((m) => (
              <option key={m.codigo} value={m.codigo}>
                {m.label}
              </option>
            ))}
          </Select>
        </Field>
        {quedaEn !== null && cuentaElegida && (
          <p className="text-sm font-medium text-error">
            {cuentaElegida.nombre} queda en {clp(quedaEn)}. Revisa que sea la cuenta desde la que pagaste.
          </p>
        )}
        {error !== null && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void pagar()} disabled={pagando || elegida === '' || avisoDelMonto !== null}>
            {pagando ? 'Pagando' : esParcial ? `Abonar ${clp(aPagar)}` : `Pagar ${clp(falta)}`}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
