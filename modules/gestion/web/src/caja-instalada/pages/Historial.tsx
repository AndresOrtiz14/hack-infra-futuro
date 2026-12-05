import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { cajaInstaladaApi } from '../../api/caja-instalada'
import { clientesApi, type Cliente } from '../../api/clientes'
import { informesApi } from '../../api/informes'
import { ventasApi, type Venta } from '../../api/ventas'
import { useAuth } from '../../lib/auth'
import { ESTADOS_VIGENTES } from '../../lib/estado-venta'
import { clp, fechaHora, hora } from '../../lib/format'
import { puedeBajarElExcelDeVentas } from '../../lib/permisos'
import { diasDe, ventanaDe } from '../../lib/rangos'
import { toast } from '../../lib/toast'
import { useFetch } from '../../lib/useFetch'
import { useRefrescar } from '../../lib/useRefrescar'
import { Modal } from '../../components/ui'
import { PedirClaveDeAdmin } from '../../components/PedirClaveDeAdmin'
import { Icono } from '../components/iconos'
import { descarteDe, type VentaPorSubir } from '../lib/cola'
import { colaDeVentas, useColaDeVentas } from '../lib/cola-de-la-caja'
import { useContextoDeLaCaja } from '../lib/contexto'
import { loUltimo, noSePudoPreguntar } from '../lib/lo-ultimo'
import { avisoDeLasQueEsperan } from '../lib/sin-internet'
import {
  clienteDeLaVenta,
  detalleDeLaQueEspera,
  detalleDeLaVenta,
  documentoDeLaQueEspera,
  lasQueEsperan,
  documentoDeLaVenta,
  estadoDeLaBoleta,
  medioDeCadaVenta,
  MEDIOS_DEL_HISTORIAL,
  nombreDelMedio,
  type DetalleDeLaCompra,
  type MedioDelHistorial,
  type TonoDelEstado,
} from '../lib/historial'

/** Lo que se lista: las vigentes y también las anuladas o rechazadas, que se ven tachadas. */
const ESTADOS_DEL_HISTORIAL = [...ESTADOS_VIGENTES, 'anulada', 'rechazada']
/** Un día de caja cabe de sobra; más que eso es otro tipo de consulta (Mis ventas, en el sistema). */
const LIMITE = 500

const TONO: Record<TonoDelEstado, string> = {
  ok: 'text-ok',
  error: 'text-error',
  alerta: 'text-alerta',
  gris: 'text-grisclaro',
}

const COLUMNAS = 'grid grid-cols-[64px_130px_minmax(0,1fr)_120px_110px_104px] items-center gap-3.5 px-3'
/** La fila que se toca para ver el detalle de la compra. */
const FILA_QUE_SE_ABRE = 'w-full text-left hover:bg-bgsoft focus-visible:bg-bgsoft'

/**
 * HISTORIAL (H del diseño): las ventas del día, una por fila, con el total
 * arriba a la derecha. Arriba de todo, las que esperan internet: "Por emitir"
 * y "Por subir" con su nube, y en rojo las que el servidor no aceptó, con su
 * mensaje y qué hacer (ver `lib/cola`). Cada fila se toca y muestra el
 * detalle de la compra (15-11-2026).
 */
export function Historial() {
  const { user, config } = useAuth()
  const { enLinea } = useContextoDeLaCaja()
  const cola = useColaDeVentas()
  const [descartando, setDescartando] = useState<VentaPorSubir | null>(null)
  const [reintentando, setReintentando] = useState<string | null>(null)
  const finDelDia = config?.horaFinDelDia
  const [texto, setTexto] = useState('')
  const [buscado, setBuscado] = useState('')
  const [rango, setRango] = useState<'hoy' | 'ayer'>('hoy')
  const [medio, setMedio] = useState<MedioDelHistorial | ''>('')
  const [bajando, setBajando] = useState(false)
  // La compra que se está mirando: una del servidor, o una que espera internet (por su clave).
  const [viendo, setViendo] = useState<{ venta: Venta; completa: boolean } | null>(null)
  const [viendoLaQueEspera, setViendoLaQueEspera] = useState<string | null>(null)

  // Se busca al dejar de escribir, no por tecla: cada búsqueda va al servidor.
  useEffect(() => {
    const t = setTimeout(() => setBuscado(texto.trim()), 300)
    return () => clearTimeout(t)
  }, [texto])

  const filtro = useMemo(
    () => ({ ...ventanaDe(rango, new Date(), finDelDia), busca: buscado || undefined, medioPago: medio || undefined }),
    [rango, finDelDia, buscado, medio],
  )
  // Sin internet se ve lo último que se supo del día (sin buscar: la búsqueda la hace el servidor).
  const guardar = <T,>(que: string, pedir: () => Promise<T>): Promise<T> =>
    buscado === '' ? loUltimo(`historial:${que}:${filtro.desde ?? ''}:${medio}`, pedir) : pedir()
  const ventasQ = useFetch<Venta[]>(
    () => guardar('ventas', () => ventasApi.listar({ ...filtro, estado: ESTADOS_DEL_HISTORIAL, limite: LIMITE })),
    [filtro],
  )
  const resumenQ = useFetch(
    () => guardar('resumen', () => ventasApi.resumen({ ...filtro, estado: [...ESTADOS_VIGENTES] })).catch(() => null),
    [filtro],
  )
  // El medio de cada venta: un listado por medio, cruzado por id (ver `medioDeCadaVenta`).
  // Un medio que falla por otra cosa queda vacío; sin red falla entero y sale lo guardado.
  const mediosQ = useFetch(
    () =>
      guardar('medios', () =>
        Promise.all(
          MEDIOS_DEL_HISTORIAL.filter((m) => medio === '' || m === medio).map((m) =>
            ventasApi
              .listar({ ...filtro, medioPago: m, estado: ESTADOS_DEL_HISTORIAL, limite: LIMITE })
              .then((vs) => ({ medio: m, ids: vs.map((v) => v.id) }))
              .catch((e: unknown) => {
                if (noSePudoPreguntar(e)) throw e
                return { medio: m, ids: [] as string[] }
              }),
          ),
        ),
      )
        .then(medioDeCadaVenta)
        .catch(() => new Map<string, string>()),
    [filtro, medio],
  )
  const clientesQ = useFetch<Cliente[]>(() => loUltimo('clientes', () => clientesApi.listar()).catch(() => []))
  const clientes = useMemo(() => new Map((clientesQ.data ?? []).map((c) => [c.id, c])), [clientesQ.data])

  useRefrescar(() => {
    ventasQ.reload()
    resumenQ.reload()
    mediosQ.reload()
  })

  // Cuando una sube, el listado del servidor la trae: se pide de nuevo.
  const subidas = cola.ventas.length
  useEffect(() => {
    if (!navigator.onLine) return
    ventasQ.reload()
    resumenQ.reload()
    mediosQ.reload()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subidas])

  const ventas = ventasQ.data ?? []
  const esperan = lasQueEsperan(cola.ventas, { medio, busca: buscado })
  const aviso = avisoDeLasQueEsperan({ enLinea, porSubir: cola.porSubir })
  // El total de hoy suma lo vendido sin internet: esa plata ya está en el cajón.
  const deHoy = rango === 'hoy' ? esperan : []
  const resumen =
    resumenQ.data || deHoy.length > 0
      ? {
          monto: (resumenQ.data?.monto ?? 0) + deHoy.reduce((s, v) => s + v.vista.total, 0),
          cantidad: (resumenQ.data?.cantidad ?? 0) + deHoy.length,
        }
      : null

  async function reintentar(clave: string) {
    if (!navigator.onLine) {
      toast('Sin internet no se puede subir. Vuelve a intentarlo con la conexión.', 'error')
      return
    }
    setReintentando(clave)
    try {
      const r = await colaDeVentas.reintentar(clave)
      if (r.subidas.some((s) => s.venta.clave === clave)) toast('La venta subió.')
      else if (r.ocupada) toast('Se están subiendo las ventas en otra ventana. Mira de nuevo en un momento.')
    } finally {
      setReintentando(null)
    }
  }
  /**
   * Abre la compra al tiro con la fila del listado (que ya trae lo que se
   * llevó) y después la completa con el detalle: con qué pagó y con qué
   * tarjeta solo vienen en `consultar`. Sin internet se queda con la fila.
   */
  async function verLaVenta(v: Venta) {
    setViendo({ venta: v, completa: false })
    try {
      const completa = await ventasApi.consultar(v.id)
      // Solo si sigue mirando la misma: una respuesta vieja no pisa otra compra.
      setViendo((actual) => (actual?.venta.id === v.id ? { venta: completa, completa: true } : actual))
    } catch {
      setViendo((actual) => (actual?.venta.id === v.id ? { ...actual, completa: true } : actual))
    }
  }
  // Si la que espera sube o se descarta mientras se mira, el detalle se cierra.
  const laQueEspera = viendoLaQueEspera === null ? null : (cola.ventas.find((v) => v.clave === viendoLaQueEspera) ?? null)

  const puedeBajar = puedeBajarElExcelDeVentas(user, config?.modulosActivos)

  async function bajarExcel() {
    setBajando(true)
    try {
      const { desde, hasta } = diasDe(rango, new Date(), finDelDia)
      await informesApi.ventasEnExcel(desde, hasta)
    } catch (e) {
      toast(e instanceof Error ? e.message : 'No se pudo bajar el Excel', 'error')
    } finally {
      setBajando(false)
    }
  }

  return (
    <main className="flex min-h-0 flex-1 flex-col bg-white px-7 pt-5">
      <div className="mx-auto flex min-h-0 w-full max-w-[1000px] flex-1 flex-col gap-3">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <label className="flex h-11 w-[320px] items-center gap-2.5 rounded-[10px] border border-linea bg-white px-3.5 focus-within:border-acento">
              <span className="text-grisclaro">
                <Icono nombre="buscar" />
              </span>
              <input
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                placeholder="Boleta, cliente o monto"
                aria-label="Buscar una venta"
                className="min-w-0 flex-1 bg-transparent text-[15px] placeholder:text-grisclaro outline-none!"
              />
            </label>
            <Selector valor={rango} onCambiar={(v) => setRango(v as 'hoy' | 'ayer')} etiqueta="Qué día">
              <option value="hoy">Hoy</option>
              <option value="ayer">Ayer</option>
            </Selector>
            <Selector valor={medio} onCambiar={(v) => setMedio(v as MedioDelHistorial | '')} etiqueta="Con qué se pagó">
              <option value="">Todos los medios</option>
              {MEDIOS_DEL_HISTORIAL.map((m) => (
                <option key={m} value={m}>
                  {nombreDelMedio(m)}
                </option>
              ))}
            </Selector>
          </div>
          <div className="text-right">
            <div className="font-mono text-[26px] font-semibold tracking-[-0.02em]">{resumen ? clp(resumen.monto) : ' '}</div>
            <div className="text-[13px] text-gris">
              {resumen ? `${resumen.cantidad === 1 ? '1 venta' : `${resumen.cantidad} ventas`} ${rango === 'hoy' ? 'hoy' : 'ayer'}` : ' '}
            </div>
          </div>
        </div>

        {(aviso !== null || puedeBajar) && (
          <div className="flex items-center justify-between gap-4">
            {aviso !== null ? (
              <p className="inline-flex min-w-0 items-center gap-2 text-[15px] text-alerta">
                <Icono nombre={enLinea ? 'nube' : 'sinnube'} />
                <span>
                  <span className="font-semibold">{aviso.fuerte}</span> {aviso.resto}
                </span>
              </p>
            ) : (
              <span />
            )}
            {puedeBajar && (
            <button
              type="button"
              onClick={() => void bajarExcel()}
              disabled={bajando || ventas.length === 0}
              className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-acento disabled:text-grisclaro"
            >
              <Icono nombre="bajar" tam={16} />
              {bajando ? 'Bajando' : 'Bajar en Excel'}
            </button>
            )}
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto border-t border-linea">
          {esperan.map((v) => (
            <LaQueEspera
              key={v.clave}
              venta={v}
              reintentando={reintentando === v.clave}
              onVer={() => setViendoLaQueEspera(v.clave)}
              onReintentar={() => void reintentar(v.clave)}
              onDescartar={() => setDescartando(v)}
            />
          ))}
          {ventasQ.error ? (
            <div className="flex items-center justify-between gap-3 py-4 text-sm text-error">
              <span>No pudimos traer las ventas: {ventasQ.error}</span>
              <button type="button" onClick={ventasQ.reload} className="min-h-11 font-semibold text-acento">
                Reintentar
              </button>
            </div>
          ) : ventasQ.loading ? (
            <p className="py-6 text-center text-[15px] text-grisclaro">Trayendo las ventas</p>
          ) : ventas.length === 0 && esperan.length > 0 ? null : ventas.length === 0 ? (
            <p className="py-6 text-center text-[15px] text-grisclaro">
              {buscado || medio ? 'Ninguna venta calza con lo que buscas.' : `Todavía no hay ventas ${rango === 'hoy' ? 'hoy' : 'ayer'}.`}
            </p>
          ) : (
            ventas.map((v) => {
              const estado = estadoDeLaBoleta(v)
              const tachada = v.estado === 'anulada' || v.estado === 'rechazada'
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => void verLaVenta(v)}
                  title="Ver el detalle de la compra"
                  className={`${COLUMNAS} ${FILA_QUE_SE_ABRE} h-11 border-b border-linea`}
                >
                  <span className="font-mono text-sm text-gris">{hora(v.fecha)}</span>
                  <span className="truncate text-[15px] font-semibold">{documentoDeLaVenta(v)}</span>
                  <span className="truncate text-[15px]">{clienteDeLaVenta(v, clientes)}</span>
                  <span className="truncate text-sm text-gris">{mediosQ.data?.get(v.id) ?? (medio ? nombreDelMedio(medio) : '')}</span>
                  <span className={`text-sm font-semibold ${TONO[estado.tono]}`}>{estado.texto}</span>
                  <span className={`text-right font-mono text-[15px] font-semibold ${tachada ? 'text-grisclaro line-through' : ''}`}>
                    {clp(v.totales.total)}
                  </span>
                </button>
              )
            })
          )}
        </div>
      </div>

      {viendo !== null && (
        <Modal open onClose={() => setViendo(null)} title={documentoDeLaVenta(viendo.venta)} ancho="lg" sinPreguntarAlCerrar>
          <ElDetalleDeLaCompra
            detalle={detalleDeLaVenta(viendo.venta, clientes, mediosQ.data?.get(viendo.venta.id))}
            estado={estadoDeLaBoleta(viendo.venta)}
            buscandoElMedio={!viendo.completa}
          />
        </Modal>
      )}

      {laQueEspera !== null && (
        <Modal open onClose={() => setViendoLaQueEspera(null)} title={detalleDeLaQueEspera(laQueEspera).titulo} ancho="lg" sinPreguntarAlCerrar>
          <ElDetalleDeLaCompra
            detalle={detalleDeLaQueEspera(laQueEspera)}
            estado={laQueEspera.estado === 'con_problema' ? { texto: 'No subió', tono: 'error' } : { texto: 'Por subir', tono: 'alerta' }}
            buscandoElMedio={false}
          />
        </Modal>
      )}

      {descartando !== null && (
        <PedirClaveDeAdmin
          titulo="Descartar esta venta pide la clave de un administrador"
          verbo="Descartar la venta"
          onClose={() => setDescartando(null)}
          onConfirmar={async (claveDelAdministrador) => {
            if (!enLinea) throw new Error('Descartar necesita internet: la clave del administrador la revisa el sistema.')
            await colaDeVentas.descartar(descartando.clave, (v) =>
              cajaInstaladaApi.descartarVenta(descarteDe(v, claveDelAdministrador), v.sucursal),
            )
            setDescartando(null)
            toast('Venta descartada. Quedó anotada en la bitácora.')
          }}
        >
          <div className="space-y-3 leading-relaxed">
            <p>
              La venta de las {hora(descartando.venta.hechaEn)} por <span className="font-mono font-semibold text-tinta">{clp(descartando.vista.total)}</span>{' '}
              se borra de este computador y no se sube nunca: su boleta no llega al SII y no entra en la cuenta de la caja.
            </p>
            {descartando.venta.folio != null && (
              <p className="font-semibold text-error">
                La boleta N° {descartando.venta.folio} ya está impresa. Si la descartas, ese folio no llega al SII y el dueño recibe un aviso para anularlo.
              </p>
            )}
            <p>Si el cliente pagó, el dinero está en el cajón igual. Descártala solo si la vas a hacer de nuevo o si nunca se cobró. Queda anotado en la bitácora.</p>
          </div>
        </PedirClaveDeAdmin>
      )}
    </main>
  )
}

const NOMBRE_DEL_MEDIO: Record<string, string> = { efectivo: 'Efectivo', debito: 'Débito', credito: 'Crédito', fiado: 'Fiado' }

/**
 * UNA VENTA QUE ESPERA INTERNET: "Por emitir" y "Por subir" con la nube, o en
 * rojo la que el servidor no aceptó, con su mensaje, Reintentar y Descartar.
 */
function LaQueEspera({
  venta,
  reintentando,
  onVer,
  onReintentar,
  onDescartar,
}: {
  venta: VentaPorSubir
  reintentando: boolean
  onVer: () => void
  onReintentar: () => void
  onDescartar: () => void
}) {
  const problema = venta.estado === 'con_problema'
  return (
    <div className={`border-b border-linea ${problema ? 'bg-errorbg/60' : ''}`}>
      <button type="button" onClick={onVer} title="Ver el detalle de la compra" className={`${COLUMNAS} ${FILA_QUE_SE_ABRE} h-11`}>
        <span className="font-mono text-sm text-gris">{hora(venta.venta.hechaEn)}</span>
        {/* La que salió con folio propio ya es una boleta, con su número en el papel; la otra espera el suyo. */}
        <span className={`truncate text-[15px] font-semibold ${problema ? 'text-error' : 'text-alerta'}`}>
          {documentoDeLaQueEspera(venta.vista)}
        </span>
        <span className="truncate text-[15px]">{venta.vista.cliente ?? 'Consumidor final'}</span>
        <span className="truncate text-sm text-gris">{NOMBRE_DEL_MEDIO[venta.vista.medio] ?? venta.vista.medio}</span>
        {problema ? (
          <span className="text-sm font-semibold text-error">No subió</span>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-alerta">
            <Icono nombre="nube" tam={16} />
            Por subir
          </span>
        )}
        <span className="text-right font-mono text-[15px] font-semibold">{clp(venta.vista.total)}</span>
      </button>
      {problema && (
        <div className="flex items-center justify-between gap-4 pb-2.5 pl-[90px] pr-3">
          <p className="min-w-0 text-sm text-error">{venta.problema}</p>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={onReintentar}
              disabled={reintentando}
              className="h-9 rounded-lg border border-linea bg-white px-3.5 text-sm font-semibold text-tinta hover:bg-bgsoft disabled:opacity-50"
            >
              {reintentando ? 'Subiendo' : 'Reintentar'}
            </button>
            <button
              type="button"
              onClick={onDescartar}
              className="h-9 rounded-lg border border-errorlinea bg-white px-3.5 text-sm font-semibold text-error hover:bg-errorbg"
            >
              Descartar
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * EL DETALLE DE LA COMPRA (15-11-2026): a nombre de quién y cuándo, lo que se
 * llevó renglón por renglón (con la rebaja de la promoción), el total y con
 * qué pagó. Los renglones suman el total, igual que el papel.
 */
function ElDetalleDeLaCompra({
  detalle,
  estado,
  buscandoElMedio,
}: {
  detalle: DetalleDeLaCompra
  estado: { texto: string; tono: TonoDelEstado }
  buscandoElMedio: boolean
}) {
  const conPrecio = detalle.renglones.some((r) => r.precioUnitario !== null)
  const pagoCon = [
    detalle.medio,
    detalle.tarjeta,
    detalle.pago && `entregó ${clp(detalle.pago.paga)}`,
    detalle.pago && `vuelto ${clp(detalle.pago.vuelto)}`,
  ].filter(Boolean)
  return (
    <div className="space-y-4 text-[15px]">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="truncate font-semibold text-tinta">{detalle.cliente}</div>
          <div className="text-sm text-gris">
            {fechaHora(detalle.cuando)}
            {detalle.atendio && ` · Atendió ${detalle.atendio}`}
          </div>
        </div>
        <span className={`shrink-0 text-sm font-semibold ${TONO[estado.tono]}`}>{estado.texto}</span>
      </div>

      {detalle.renglones.length === 0 ? (
        <p className="border-y border-linea py-4 text-center text-sm text-grisclaro">Esta venta no tiene productos.</p>
      ) : (
        <table className="w-full">
          <thead>
            <tr className="border-b border-linea text-left text-xs font-medium text-gris">
              <th className="py-2 pr-3 font-medium">Cant.</th>
              <th className="py-2 pr-3 font-medium">Producto</th>
              {conPrecio && <th className="py-2 pr-3 text-right font-medium">Precio</th>}
              <th className="py-2 text-right font-medium">Total</th>
            </tr>
          </thead>
          <tbody>
            {detalle.renglones.map((r) => (
              <tr key={r.clave} className="border-b border-linea align-top last:border-0">
                <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-sm text-gris">{r.cantidad}</td>
                <td className="py-2.5 pr-3">
                  {r.descripcion}
                  {r.rebaja > 0 && <div className="text-xs text-ok">Rebaja {clp(r.rebaja)}</div>}
                </td>
                {conPrecio && (
                  <td className="whitespace-nowrap py-2.5 pr-3 text-right font-mono text-sm text-gris">
                    {r.precioUnitario !== null ? clp(r.precioUnitario) : ''}
                  </td>
                )}
                <td className="whitespace-nowrap py-2.5 text-right font-mono font-semibold">{clp(r.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <div className="space-y-1.5 border-t border-linea pt-3">
        <div className="flex items-baseline justify-between">
          <span className="font-semibold">Total</span>
          <span className="font-mono text-xl font-semibold tracking-[-0.02em]">{clp(detalle.total)}</span>
        </div>
        {detalle.seCobro !== null && (
          <div className="flex justify-between text-sm text-gris">
            <span>Se cobró en efectivo (redondeo)</span>
            <span className="font-mono">{clp(detalle.seCobro)}</span>
          </div>
        )}
        {detalle.devuelto > 0 && (
          <>
            <div className="flex justify-between text-sm text-error">
              <span>Devuelto con nota de crédito</span>
              <span className="font-mono">-{clp(detalle.devuelto)}</span>
            </div>
            <div className="flex justify-between text-sm font-semibold">
              <span>Quedó</span>
              <span className="font-mono">{clp(detalle.total - detalle.devuelto)}</span>
            </div>
          </>
        )}
      </div>

      {(pagoCon.length > 0 || buscandoElMedio) && (
        <p className="rounded-[10px] bg-bgsoft px-4 py-3 text-sm text-gris">
          {pagoCon.length > 0 ? (
            <>
              Pagado con <span className="font-semibold text-tinta">{pagoCon[0]}</span>
              {pagoCon.length > 1 && ` · ${pagoCon.slice(1).join(' · ')}`}
            </>
          ) : (
            'Buscando con qué se pagó'
          )}
        </p>
      )}
    </div>
  )
}

/** Un filtro con forma de botón, como en el diseño ("Hoy", "Todos los medios"). */
function Selector({
  valor,
  onCambiar,
  etiqueta,
  children,
}: {
  valor: string
  onCambiar: (valor: string) => void
  etiqueta: string
  children: ReactNode
}) {
  return (
    <select
      value={valor}
      onChange={(e) => onCambiar(e.target.value)}
      aria-label={etiqueta}
      className="h-11 cursor-pointer rounded-[10px] border border-linea bg-white px-[18px] text-[15px] font-semibold text-tinta hover:bg-bgsoft focus:border-acento focus:outline-none"
    >
      {children}
    </select>
  )
}
