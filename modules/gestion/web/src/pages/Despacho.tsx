import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { despachoApi, type Remito, type ItemRemito } from '../api/despacho'
import { productosApi, type Producto } from '../api/productos'
import { clientesApi, type Cliente } from '../api/clientes'
import { sucursalesApi, type Sucursal } from '../api/sucursales'
import { tokens } from '../api/client'
import { useAuth } from '../lib/auth'
import { cabeceraDelTicket, emisorDelPapel } from '../lib/datos-negocio'
import { GuiaImprimible, imprimirGuia, type DatosGuia } from '../components/GuiaImprimible'
import { ventasApi } from '../api/ventas'
import { nuevaClaveDeIntento } from '../api/clave-de-intento'
import { facturarGuia } from '../lib/facturar-guia'
import { toast } from '../lib/toast'
import { useFetch } from '../lib/useFetch'
import { preciosClienteApi } from '../api/precios-cliente'
import { precioAlCambiarDeCliente, precioParaElCliente, preciosEspeciales } from '../lib/precio-del-cliente'
import { clp, fecha } from '../lib/format'
import { useTerminos } from '../lib/terminologia'
import { avisoDeDatosDeFactura } from '../lib/datos-de-factura'
import { este, nuevo, segunGenero } from '../lib/genero-del-termino'
import { SelectorDeProducto } from '../components/SelectorDeProducto'
import { AvisoDeGuiasElectronicas, GuiaAnteElSii } from '../components/GuiaAnteElSii'
import { alGuardarLaGuia } from '../lib/guia-electronica'
import { guiasApi, type EstadoGuiaElectronica } from '../api/guias'
import {
  estadoDeLaGuia,
  limitesDelPeriodo,
  periodoDe,
  resumenDeGuias,
  type AtajoDePeriodo,
} from '../lib/guias-del-periodo'
import { PedirClaveDeAdmin } from '../components/PedirClaveDeAdmin'
import {
  EsqueletoDeTabla,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBox,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
} from '../components/ui'

function fechaCorta(iso?: string) {
  return iso ? fecha(iso) : ''
}

export function Despacho() {
  const [pestana, setPestana] = useState<'pendientes' | 'todas'>('pendientes')
  /** Sube con cada cambio, para que "Todas" se vuelva a pedir junto con las pendientes. */
  const [cambios, setCambios] = useState(0)
  const pendientesQ = useFetch<Remito[]>(() => despachoApi.pendientes())
  const { data, loading, error } = pendientesQ
  const reload = () => {
    pendientesQ.reload()
    setCambios((n) => n + 1)
  }
  const clientesQ = useFetch<Cliente[]>(() => clientesApi.listar())
  const { config } = useAuth()
  const [modal, setModal] = useState(false)
  /** La guía que se está por imprimir. Se pinta escondida y el CSS la saca en papel. */
  const [guia, setGuia] = useState<DatosGuia | null>(null)
  // El local que despacha va en el papel: el camión sale de uno concreto, y en
  // consolidado no hay ninguno, así que queda sin esa línea.
  const sucursalesQ = useFetch<Sucursal[]>(() => sucursalesApi.listar())
  /** Guía que se está facturando. */
  const [facturando, setFacturando] = useState<Remito | null>(null)
  const t = useTerminos()
  /** La guía que se está por anular, con lo que se le dice, mientras se espera la clave del administrador. */
  const [anulando, setAnulando] = useState<{ remito: Remito; texto: string } | null>(null)
  /** Si las guías van al SII (24-10-2026). `null` con un servidor de antes. */
  const guiasQ = useFetch<EstadoGuiaElectronica | null>(() => guiasApi.estado())

  const nombreCliente = useMemo(() => {
    const map = new Map((clientesQ.data ?? []).map((c) => [c.id, c.nombre]))
    return (id?: string) => (id ? map.get(id) ?? '' : '')
  }, [clientesQ.data])

  /**
   * El papel que se lleva el repartidor.
   *
   * Los datos salen de lo que ya está en pantalla: pedir el detalle de nuevo
   * agregaría una espera justo cuando el camión está por salir.
   */
  function imprimir(r: Remito) {
    const cliente = (clientesQ.data ?? []).find((c) => c.id === r.clienteId)
    setGuia({
      ...cabeceraDelTicket(config),
      ...emisorDelPapel(config),
      local:
        (sucursalesQ.data ?? []).find((x) => x.id === tokens.sucursal)?.nombre ?? null,
      numero: r.numero ?? null,
      fecha: r.fecha,
      cliente: cliente?.nombre ?? 'Cliente',
      rutCliente: cliente?.rut ?? null,
      // La de contacto y no la fiscal: es a dónde va el camión, no dónde
      // tributa el cliente.
      direccionEntrega: cliente?.direccion ?? null,
      items: (r.items ?? []).map((i) => ({
        descripcion: i.descripcion,
        cantidad: i.cantidad,
        precioUnitario: i.precioUnitario ?? null,
      })),
      total: r.valorizado === true ? (r.total ?? null) : null,
    })
    imprimirGuia()
  }

  /**
   * Anular deshace la guía entera y está pegado a Facturar: un toque de más y
   * se iba la guía del camión que ya salió. Se pregunta antes.
   *
   * Y PIDE LA CLAVE DE UN ADMINISTRADOR (revisión del 28-11-2026, #58): anular
   * devuelve al stock todo lo que salió en el camión, y lo hacía cualquiera.
   * El aviso de lo que pasa va en el mismo cuadro donde se escribe la clave.
   */
  async function anular(r: Remito) {
    const nombre = nombreCliente(r.clienteId)
    // La guía electrónica ya llegó al SII y no se borra de allá: queda anotada
    // como anulada en el libro de guías del mes.
    const electronica = guiasQ.data ? await guiasApi.deUnOrigen(r.id) : null
    setAnulando({
      remito: r,
      texto:
        `${este(t.remito)}${nombre ? ` de ${nombre}` : ''} deja de estar pendiente, ya no se puede facturar y lo que salió vuelve al stock.` +
        (electronica ? ' La guía electrónica ya está en el SII: queda anulada en tu libro de guías.' : ''),
    })
  }

  return (
    <div>
      {/* Se pinta escondida; el CSS de impresión la saca en papel carta. */}
      <GuiaImprimible datos={guia} />

      {anulando !== null && (
        <PedirClaveDeAdmin
          titulo={`¿Anular ${t.remito.min} N° ${anulando.remito.numero ?? ''}?`}
          verbo="Sí, anular"
          onClose={() => setAnulando(null)}
          onConfirmar={async (clave) => {
            await despachoApi.anular(anulando.remito.id, clave)
            setAnulando(null)
            reload()
          }}
        >
          <p>{anulando.texto}</p>
          <p className="mt-2">Para anular{segunGenero(t.remito, 'lo', 'la')}, pídele a un administrador que escriba su clave.</p>
        </PedirClaveDeAdmin>
      )}

      {/* Al facturar una, sale de "Por facturar": el subtítulo dice dónde
          sigue, para que no parezca que se perdió. */}
      <PageHeader
        title={t.remito.plural}
        subtitle={`Por facturar tiene ${segunGenero(t.remito, 'los', 'las')} que faltan facturar. ${segunGenero(t.remito, 'Todos', 'Todas')} tiene ${segunGenero(t.remito, 'los', 'las')} del período con su estado, también ${segunGenero(t.remito, 'los facturados y los anulados', 'las facturadas y las anuladas')}.`}
        action={<Button onClick={() => setModal(true)}>+ {nuevo(t.remito)}</Button>}
      />

      <AvisoDeGuiasElectronicas estado={guiasQ.data ?? null} />

      <div role="tablist" aria-label={t.remito.plural} className="mb-4 flex flex-wrap gap-1.5 border-b border-linea">
        {(
          [
            { id: 'pendientes', nombre: 'Por facturar' },
            { id: 'todas', nombre: segunGenero(t.remito, 'Todos', 'Todas') },
          ] as const
        ).map((p) => (
          <button
            key={p.id}
            role="tab"
            aria-selected={pestana === p.id}
            onClick={() => setPestana(p.id)}
            className={`-mb-px min-h-11 rounded-t-lg border-b-2 px-4 text-sm font-medium transition-colors ${
              pestana === p.id ? 'border-acento text-tinta' : 'border-transparent text-gris hover:text-tinta'
            }`}
          >
            {p.nombre}
          </button>
        ))}
      </div>

      {pestana === 'todas' && (
        <TodasLasGuias
          cambios={cambios}
          nombreCliente={nombreCliente}
          onImprimir={imprimir}
          onFacturar={setFacturando}
          onAnular={(r) => void anular(r)}
          guias={guiasQ.data ?? null}
        />
      )}

      {pestana === 'pendientes' && loading && <EsqueletoDeTabla />}
      {pestana === 'pendientes' && error && <ErrorBox message={error} />}

      {pestana === 'pendientes' && data && (
        <Card>
          {data.length === 0 ? (
            <EmptyState message={`No hay ${t.remito.pluralMin} pendientes de facturar.`} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-linea text-left text-xs font-medium text-gris">
                    <th className="px-4 py-2.5">N°</th>
                    <th className="px-4 py-2.5">Cliente</th>
                    <th className="px-4 py-2.5">Fecha</th>
                    <th className="px-4 py-2.5">Ítems</th>
                    <th className="px-4 py-2.5">Estado</th>
                    <th className="px-4 py-2.5"></th>
                  </tr>
                </thead>
                <tbody>
                  {data.map((r) => (
                    <tr key={r.id} className="border-b border-linea last:border-0">
                      <td className="px-4 py-2.5 font-mono tabular-nums text-gris">{r.numero ?? ''}</td>
                      <td className="px-4 py-2.5">{nombreCliente(r.clienteId)}</td>
                      <td className="px-4 py-2.5 text-gris">{fechaCorta(r.fecha)}</td>
                      <td className="px-4 py-2.5 text-gris">{r.items?.length ?? 0}</td>
                      <td className="px-4 py-2.5">
                        {/* Todas las de esta lista están igual: despachadas y sin
                            factura. El estado interno ("emitido") no le dice
                            nada al que despacha. */}
                        <Badge tone="green">Por facturar</Badge>
                        <GuiaAnteElSii origenId={r.id} estado={guiasQ.data ?? null} />
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        {/* Facturar desde acá y no rehaciendo la venta en el
                            punto de venta: esa venta descontaba el stock por
                            segunda vez, porque la mercadería ya salió al
                            despacharla. */}
                        <button
                          onClick={() => imprimir(r)}
                          className="mr-2 min-h-11 px-2 text-[13px] font-medium text-gris hover:text-tinta"
                        >
                          Imprimir
                        </button>
                        <button
                          onClick={() => setFacturando(r)}
                          className="mr-6 min-h-11 px-2 text-[13px] font-medium text-acento hover:underline"
                        >
                          Facturar
                        </button>
                        <button
                          onClick={() => anular(r)}
                          className="min-h-11 px-2 text-[13px] font-medium text-gris hover:text-error"
                        >
                          Anular
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {facturando && (
        <FacturarGuiaModal
          key={facturando.id}
          remito={facturando}
          nombreCliente={nombreCliente(facturando.clienteId)}
          cliente={(clientesQ.data ?? []).find((c) => c.id === facturando.clienteId) ?? null}
          onClose={() => setFacturando(null)}
          onFacturado={() => {
            setFacturando(null)
            reload()
          }}
        />
      )}

      <NuevaGuiaModal
        open={modal}
        guias={guiasQ.data ?? null}
        onClose={() => setModal(false)}
        onCreated={() => {
          setModal(false)
          reload()
        }}
      />
    </div>
  )
}

/**
 * TODAS LAS GUÍAS DEL PERÍODO, no solo las que faltan facturar.
 *
 * La facturada o la anulada desaparecía de la pantalla y no había dónde
 * revisar qué se despachó el mes pasado ni a quién. Acá están todas con su
 * estado en palabras y cuánto suma cada grupo; las acciones son las mismas de
 * "Por facturar", y facturar o anular solo se ofrece a la que todavía se puede.
 */
function TodasLasGuias({
  cambios,
  nombreCliente,
  onImprimir,
  onFacturar,
  onAnular,
  guias,
}: {
  /** Si las guías van al SII. */
  guias: EstadoGuiaElectronica | null
  cambios: number
  nombreCliente: (id?: string) => string
  onImprimir: (r: Remito) => void
  onFacturar: (r: Remito) => void
  onAnular: (r: Remito) => void
}) {
  const t = useTerminos()
  const [atajo, setAtajo] = useState<AtajoDePeriodo | null>('mes')
  const [rango, setRango] = useState(() => periodoDe('mes'))
  const { data, loading, error } = useFetch<Remito[]>(() => {
    const { desde, hasta } = limitesDelPeriodo(rango.desde, rango.hasta)
    return despachoApi.delPeriodo(desde, hasta)
  }, [rango.desde, rango.hasta, cambios])
  const resumen = resumenDeGuias(data ?? [])
  const cuantas = (n: number) => `${n} ${n === 1 ? t.remito.min : t.remito.pluralMin}`

  return (
    <>
      <Card className="mb-4 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { clave: 'mes', label: 'Este mes' },
                { clave: 'mesPasado', label: 'Mes pasado' },
              ] as const
            ).map((a) => (
              <Button
                key={a.clave}
                variant={atajo === a.clave ? 'primary' : 'ghost'}
                onClick={() => {
                  setAtajo(a.clave)
                  setRango(periodoDe(a.clave))
                }}
                className="whitespace-nowrap"
              >
                {a.label}
              </Button>
            ))}
          </div>
          <Field label="Desde">
            <Input
              type="date"
              value={rango.desde}
              onChange={(e) => {
                setAtajo(null)
                setRango((r) => ({ ...r, desde: e.target.value }))
              }}
            />
          </Field>
          <Field label="Hasta">
            <Input
              type="date"
              value={rango.hasta}
              onChange={(e) => {
                setAtajo(null)
                setRango((r) => ({ ...r, hasta: e.target.value }))
              }}
            />
          </Field>
        </div>
      </Card>

      {loading && <EsqueletoDeTabla />}
      {error && <ErrorBox message={error} />}

      {data && (
        <Card>
          {data.length === 0 ? (
            <EmptyState message={`No hay ${t.remito.pluralMin} en estas fechas.`} />
          ) : (
            <>
              {/* Cuánto suma cada estado. Lo anulado va aparte: esa mercadería
                  volvió al stock y no se cobra. */}
              <div className="grid gap-3 border-b border-linea px-4 py-3 text-sm sm:grid-cols-3">
                <div>
                  <div className="text-xs text-gris">Por facturar</div>
                  <div className="font-medium tabular-nums">{clp(resumen.porFacturar.total)}</div>
                  <div className="text-xs text-gris">{cuantas(resumen.porFacturar.cantidad)}</div>
                </div>
                <div>
                  <div className="text-xs text-gris">{segunGenero(t.remito, 'Facturados', 'Facturadas')}</div>
                  <div className="font-medium tabular-nums">{clp(resumen.facturadas.total)}</div>
                  <div className="text-xs text-gris">{cuantas(resumen.facturadas.cantidad)}</div>
                </div>
                <div>
                  <div className="text-xs text-gris">{segunGenero(t.remito, 'Anulados', 'Anuladas')}</div>
                  <div className="font-medium tabular-nums text-gris">{clp(resumen.anuladas.total)}</div>
                  <div className="text-xs text-gris">{cuantas(resumen.anuladas.cantidad)}</div>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-linea text-left text-xs font-medium text-gris">
                      <th className="px-4 py-2.5">N°</th>
                      <th className="px-4 py-2.5">Fecha</th>
                      <th className="px-4 py-2.5">Cliente</th>
                      <th className="px-4 py-2.5">Estado</th>
                      <th className="px-4 py-2.5 text-right">Total</th>
                      <th className="px-4 py-2.5"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.map((r) => {
                      const estado = estadoDeLaGuia(r.estado, t.remito)
                      const porFacturar = r.estado === 'emitido'
                      return (
                        <tr key={r.id} className="border-b border-linea last:border-0">
                          <td className="px-4 py-2.5 font-mono tabular-nums text-gris">{r.numero ?? ''}</td>
                          <td className="px-4 py-2.5 text-gris">{fechaCorta(r.fecha)}</td>
                          <td className="px-4 py-2.5">{nombreCliente(r.clienteId)}</td>
                          <td className="px-4 py-2.5">
                            <Badge tone={estado.tono}>{estado.texto}</Badge>
                            <GuiaAnteElSii origenId={r.id} estado={guias} />
                          </td>
                          <td
                            className={`px-4 py-2.5 text-right tabular-nums ${r.estado === 'anulado' ? 'text-gris line-through' : ''}`}
                          >
                            {r.total == null ? <span className="text-gris">Sin precio</span> : clp(r.total)}
                          </td>
                          <td className="px-4 py-2.5 text-right whitespace-nowrap">
                            <button
                              onClick={() => onImprimir(r)}
                              className="mr-2 min-h-11 px-2 text-[13px] font-medium text-gris hover:text-tinta"
                            >
                              Imprimir
                            </button>
                            {porFacturar && (
                              <>
                                <button
                                  onClick={() => onFacturar(r)}
                                  className="mr-6 min-h-11 px-2 text-[13px] font-medium text-acento hover:underline"
                                >
                                  Facturar
                                </button>
                                <button
                                  onClick={() => onAnular(r)}
                                  className="min-h-11 px-2 text-[13px] font-medium text-gris hover:text-error"
                                >
                                  Anular
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Card>
      )}
    </>
  )
}

/**
 * Factura una guía ya despachada.
 *
 * POR QUÉ EXISTE: no había forma de facturar una guía desde el sistema. Había
 * que rehacer la venta a mano en el punto de venta, y esa venta descontaba el
 * stock POR SEGUNDA VEZ (la mercadería ya había salido al despacharla). El
 * sistema terminaba diciendo que había la mitad de lo que había.
 *
 * La venta se crea con `remitoOrigenId`, que es lo que le dice a inventario que
 * no vuelva a descontar.
 */
function FacturarGuiaModal({
  remito,
  nombreCliente,
  cliente,
  onClose,
  onFacturado,
}: {
  remito: Remito
  nombreCliente: string
  /** Para decir antes de facturar qué le falta, en vez de dejar un borrador rechazado. */
  cliente: Cliente | null
  onClose: () => void
  onFacturado: () => void
}) {
  const t = useTerminos()
  const [tipoDoc, setTipoDoc] = useState<'boleta' | 'factura'>('factura')
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  /**
   * UNA CLAVE POR VEZ QUE SE ABRE EL CUADRO, y la venta si ya se creó (#56): si
   * falla emitirla o marcar la guía, el reintento retoma esa venta en vez de
   * sacar otra factura al mismo cliente.
   */
  const [clave] = useState(() => nuevaClaveDeIntento('guia'))
  const [ventaYaCreada, setVentaYaCreada] = useState<string | null>(null)

  const items = remito.items ?? []
  /** Sin precio no hay qué cobrar: la guía se emitió sin valorizar. */
  const sinPrecio = items.filter((i) => i.precioUnitario == null)
  const total = items.reduce((s, i) => s + Math.round((i.precioUnitario ?? 0) * i.cantidad), 0)
  const faltaDato =
    tipoDoc === 'factura' && cliente ? avisoDeDatosDeFactura(nombreCliente, cliente, t.cliente.plural) : null

  async function facturar() {
    if (guardando || sinPrecio.length > 0 || faltaDato) return
    setGuardando(true)
    setError(null)
    try {
      await facturarGuia(
        { crearVenta: ventasApi.crearBorrador, emitirVenta: ventasApi.emitir, marcarGuia: despachoApi.facturar },
        {
          remitoId: remito.id,
          venta: {
            tipoDocumento: tipoDoc,
            clienteId: remito.clienteId!,
            fecha: new Date().toISOString(),
            formaPago: 'contado',
            // El precio de la guía es el que se le prometió al cliente cuando se le
            // entregó la mercadería: se factura ese, no el de góndola de hoy.
            lineas: items.map((i) => ({
              productoId: i.productoId ?? null,
              descripcion: i.descripcion,
              cantidad: i.cantidad,
              precioUnitarioBruto: i.precioUnitario!,
              tasaIva: '19' as const,
            })),
            remitoOrigenId: remito.id,
          },
          clave,
          ventaYaCreada,
          alTenerVenta: setVentaYaCreada,
        },
      )
      // Con el género de la palabra del rubro: "Guía facturada", "Reparto facturado".
      toast(`${t.remito.singular} ${segunGenero(t.remito, 'facturado', 'facturada')}`)
      onFacturado()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo facturar')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal open onClose={onClose} title={`Facturar ${t.remito.min} N° ${remito.numero ?? ''}`}>
      <div className="space-y-4">
        <p className="text-sm text-gris">
          A nombre de <span className="font-medium text-tinta">{nombreCliente}</span>.
        </p>

        <div className="rounded-lg border border-linea">
          <table className="w-full text-sm">
            <tbody>
              {items.map((i, n) => (
                <tr key={i.id ?? n} className="border-b border-linea last:border-0">
                  <td className="px-3 py-2">{i.descripcion}</td>
                  <td className="px-3 py-2 text-right text-gris">{i.cantidad}</td>
                  <td className="px-3 py-2 text-right">
                    {i.precioUnitario == null ? (
                      <span className="text-error">sin precio</span>
                    ) : (
                      clp(Math.round(i.precioUnitario * i.cantidad))
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex justify-between border-t border-linea px-3 py-2 font-medium">
            <span>Total</span>
            <span>{clp(total)}</span>
          </div>
        </div>

        {sinPrecio.length > 0 && (
          <ErrorBox
            message={`${este(t.remito)} se emitió sin precios, así que no hay qué cobrar. ${segunGenero(t.remito, 'Anúlalo y emítelo', 'Anúlala y emítela')} de nuevo con los precios.`}
          />
        )}

        <Field label="Documento a emitir">
          {/* Con la venta ya hecha, el reintento la termina tal cual: cambiar
              el documento acá no haría otra. */}
          <Select
            value={tipoDoc}
            disabled={ventaYaCreada !== null}
            onChange={(e) => setTipoDoc(e.target.value as 'boleta' | 'factura')}
          >
            <option value="factura">Factura</option>
            <option value="boleta">Boleta</option>
          </Select>
        </Field>

        <p className="text-xs text-gris">
          El stock no se vuelve a descontar: la mercadería salió cuando se despachó.
        </p>

        {faltaDato && <ErrorBox message={faltaDato} />}
        {error && <ErrorBox message={error} />}

        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={facturar} disabled={guardando || sinPrecio.length > 0 || faltaDato !== null}>
            {guardando ? 'Facturando…' : `Facturar ${clp(total)}`}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

function NuevaGuiaModal({
  open,
  guias,
  onClose,
  onCreated,
}: {
  open: boolean
  /** Si las guías de este negocio salen al SII: cambia lo que se dice al guardar. */
  guias: EstadoGuiaElectronica | null
  onClose: () => void
  onCreated: () => void
}) {
  const productosQ = useFetch<Producto[]>(() => productosApi.listar())
  const clientesQ = useFetch<Cliente[]>(() => clientesApi.listar())
  const clientes = (clientesQ.data ?? []).filter((c) => !c.esConsumidorFinal)
  const productos = (productosQ.data ?? []).filter((p) => p.activo)

  const [clienteId, setClienteId] = useState('')
  const [items, setItems] = useState<ItemRemito[]>([])
  const [prodId, setProdId] = useState('')
  const [cant, setCant] = useState('1')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  /**
   * Parte SIN cliente y sin producto. Antes partía con el primero de cada
   * lista ya elegido ("Martini Prosecco"): si uno no se fijaba, la guía salía
   * a nombre de otro o con un producto que nadie pidió.
   */
  const effectiveCliente = clienteId
  const t = useTerminos()

  /**
   * EL PRECIO ESPECIAL DEL CLIENTE (ver `lib/precio-del-cliente`). Al cambiar
   * de cliente, lo que estaba a su precio pasa al del nuevo.
   */
  const especialesQ = useFetch(
    () => (effectiveCliente ? preciosClienteApi.listar(effectiveCliente).catch(() => []) : Promise.resolve([])),
    [effectiveCliente],
  )
  const especiales = useMemo(() => preciosEspeciales(especialesQ.data ?? []), [especialesQ.data])
  const especialesAplicados = useRef(especiales)
  useEffect(() => {
    const antes = especialesAplicados.current
    if (antes === especiales) return
    especialesAplicados.current = especiales
    const lista = productosQ.data ?? []
    setItems((prev) =>
      prev.map((it) => {
        const producto = lista.find((p) => p.id === it.productoId)
        if (producto === undefined || it.precioUnitario == null) return it
        const precio = precioAlCambiarDeCliente(it.precioUnitario, producto, it.cantidad, antes, especiales, {
          conEscalones: false,
        })
        return precio === it.precioUnitario ? it : { ...it, precioUnitario: precio }
      }),
    )
  }, [especiales, productosQ.data])

  function agregar() {
    const p = productos.find((x) => x.id === prodId)
    const cantidad = Number(cant)
    if (!p) {
      setError('Escribe o escanea el producto y tócalo en la lista.')
      return
    }
    if (cantidad <= 0) return
    setError(null)
    setItems((prev) => [
      ...prev,
      {
        productoId: p.id,
        descripcion: p.nombre,
        cantidad,
        precioUnitario: precioParaElCliente(p, cantidad, especiales, { conEscalones: false }),
      },
    ])
    setCant('1')
    // Listo para el siguiente: el campo queda vacío, como en Vender.
    setProdId('')
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!effectiveCliente) {
      setError('Elige un cliente.')
      return
    }
    if (items.length === 0) {
      setError('Agrega al menos un ítem.')
      return
    }
    setError(null)
    setSaving(true)
    try {
      const { id } = await despachoApi.crear({
        clienteId: effectiveCliente,
        fecha: new Date().toISOString(),
        items,
      })
      await despachoApi.emitir(id)
      setItems([])
      setClienteId('')
      setProdId('')
      onCreated()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={nuevo(t.remito)}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Cliente">
          <Select value={effectiveCliente} onChange={(e) => setClienteId(e.target.value)}>
            <option value="">
              {clientes.length === 0 ? 'Carga un cliente con RUT primero' : 'Elige a quién va'}
            </option>
            {clientes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.nombre}
              </option>
            ))}
          </Select>
        </Field>

        <div>
          <span className="mb-1 block text-xs font-medium text-gris">Qué sale</span>
          {/* El mismo buscador de Compras y Promociones: con dos mil productos,
              una lista desplegable sin buscador no se puede recorrer, y el
              lector de códigos no tenía dónde escribir. El buscador va en su
              propia fila: al lado de la cantidad quedaba tan angosto que los
              nombres se cortaban ("Pisco Alto Reser...") y no se distinguía
              un pisco de otro. */}
          <div className="flex flex-wrap items-start gap-2">
            <div className="w-full min-w-0">
              <SelectorDeProducto
                productos={productos}
                value={prodId}
                onChange={setProdId}
                etiqueta="Qué sale"
                detalle={(p) => clp(p.precio)}
              />
            </div>
            <Input
              type="number"
              min="1"
              value={cant}
              onChange={(e) => setCant(e.target.value)}
              className="w-20"
              aria-label="Cuántos"
            />
            <Button type="button" variant="ghost" onClick={agregar}>
              Agregar
            </Button>
          </div>
          {items.length > 0 && (
            <div className="mt-2 divide-y divide-linea rounded-lg border border-linea">
              {items.map((it, i) => (
                <div key={i} className="flex items-center justify-between px-3 py-2 text-sm">
                  <span>
                    {it.cantidad} × {it.descripcion}
                  </span>
                  <button
                    type="button"
                    onClick={() => setItems((prev) => prev.filter((_, j) => j !== i))}
                    className="text-lg text-grisclaro hover:text-error"
                    aria-label="Quitar"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Guardar le da número y descuenta el stock de lo que sale. Va al SII
            solo si el negocio tiene folios de guía: decía siempre que no
            (#59), y a quien sí los tiene le hacía creer que era interna. */}
        <p className="text-xs text-gris">{alGuardarLaGuia(guias, segunGenero(t.remito, 'lo', 'la'))}</p>

        {error && <ErrorBox message={error} />}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Guardando…' : `Guardar ${t.remito.min}`}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
