import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import type { Venta } from '../../api/ventas'
import { cajaEnVender } from '../../lib/caja-en-vender'
import { clp, hora } from '../../lib/format'
import { esVentaVigente } from '../../lib/estado-venta'
import { numeroSuelto } from '../../lib/numero-de-documento'
import { altoDeLaPantallaEnLetras, cuantasUltimasVentas } from '../../lib/mostrador-tactil'

/** ¿Es de hoy, en la hora del negocio? */
function esDeHoy(iso: string): boolean {
  const f = new Date(iso)
  const h = new Date()
  return f.getFullYear() === h.getFullYear() && f.getMonth() === h.getMonth() && f.getDate() === h.getDate()
}

/**
 * EL HUECO DE ABAJO DEL MOSTRADOR: cómo viene el día y las últimas ventas.
 *
 * Es lo que se pide con la fila esperando y hoy obligaba a irse a Mis ventas:
 * "¿me lo reimprime?" y "me equivoqué en la anterior". Cuatro renglones (dos
 * en pantallas bajas): hora, monto, documento o cliente, quién cobró, y los
 * dos botones. Arriba, una sola línea gris con el total del día, cuántas
 * ventas van, desde cuándo está abierta la caja y la hora de la última.
 * Es un vistazo, no un reporte: para eso está Resumen.
 *
 * En tablet y teléfono el hueco no existe: ahí va `compacto`, debajo de la
 * cuenta, con la última venta y su Reimprimir. Sin eso, al tocar el primer
 * producto del cliente siguiente ya no había cómo reimprimir la anterior.
 */
export function UltimasVentasDeHoy({
  ventas,
  nombreDeCliente,
  cajaAbiertaDesde,
  onReimprimir,
  onAnular,
  compacto = false,
}: {
  /** Todas las que tenga la pantalla; acá se filtran las de hoy. */
  ventas: Venta[]
  nombreDeCliente: (clienteId: string) => string | null
  /** ISO de la apertura de la caja, o null si está cerrada. */
  cajaAbiertaDesde: string | null
  onReimprimir: (venta: Venta) => void
  onAnular: (venta: Venta) => void
  /** Tablet y teléfono: solo la última, sin Anular (está en Mis ventas). */
  compacto?: boolean
}) {
  const deHoy = useMemo(
    () =>
      ventas
        .filter((v) => esVentaVigente(v.estado) && esDeHoy(v.fecha))
        .sort((a, b) => (a.fecha < b.fecha ? 1 : -1)),
    [ventas],
  )
  const caja = cajaEnVender(cajaAbiertaDesde)
  const totalHoy = deHoy.reduce((acc, v) => acc + v.totales.total, 0)
  // En pantalla baja o con letra muy grande, menos renglones: este vistazo no
  // se achica y le estaba comiendo el alto a la grilla de productos.
  const ultimas = deHoy.slice(0, cuantasUltimasVentas(compacto, altoDeLaPantallaEnLetras()))

  return (
    <div className={`mt-2 shrink-0 ${compacto ? '' : 'hidden lg:block'}`}>
      <p className="mb-2 text-xs text-gris">
        Hoy <span className="font-mono font-semibold tabular-nums text-tinta">{clp(totalHoy)}</span>
        {' · '}
        <span className="font-semibold text-tinta">{deHoy.length}</span> {deHoy.length === 1 ? 'venta' : 'ventas'}
        {caja && ` · ${caja.texto}`}
        {ultimas[0] && ` · última venta ${hora(ultimas[0].fecha)}`}
      </p>
      {caja?.aviso && (
        // El enlace con alto de dedo: dentro de la frase medía 21 px y en la
        // tablet del mostrador había que apuntarle dos veces.
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 rounded-lg border border-alertalinea bg-alertabg py-1 pl-3 pr-1 text-sm text-alerta">
          <span className="py-1">{caja.aviso}</span>
          <Link to="/caja" className="inline-flex min-h-11 shrink-0 items-center px-2 font-semibold underline">
            Ir a Caja
          </Link>
        </div>
      )}
      <div className="rounded-xl border border-linea bg-white">
        <div className="flex items-center justify-between border-b border-linea px-3.5 py-2">
          <span className="text-sm font-semibold">Últimas ventas de hoy</span>
          <Link to="/ventas" className="min-h-9 inline-flex items-center px-1 text-xs font-medium text-acento hover:underline">
            Ver todas en Mis ventas
          </Link>
        </div>
        {ultimas.length === 0 ? (
          <p className="px-3.5 py-3 text-sm text-gris">Todavía no hay ventas hoy. La primera aparece acá apenas cobres.</p>
        ) : (
          ultimas.map((v, i) => {
            const cliente = v.clienteId ? nombreDeCliente(v.clienteId) : null
            return (
              <div
                key={v.id}
                // En pantallas bajas se queda solo la última: con dos, en un notebook
                // de 768 px la grilla de productos alcanzaba para dos filas.
                className={`grid min-h-11 items-center gap-3 border-b border-linea px-3.5 text-xs text-gris last:border-b-0 ${
                  compacto ? 'grid-cols-[3.25rem_minmax(0,1fr)_auto]' : 'grid-cols-[3.25rem_5.5rem_minmax(0,1fr)_auto]'
                } ${i >= 1 ? '[@media(max-height:820px)]:hidden' : ''}`}
              >
                <span className="font-mono tabular-nums">{hora(v.fecha)}</span>
                <span className="font-mono text-sm font-semibold tabular-nums text-tinta">{clp(v.totales.total)}</span>
                <span className={compacto ? 'hidden' : 'truncate'}>
                  {numeroSuelto(v)}
                  {cliente && ` · ${cliente}`}
                  {v.vendedor && ` · ${v.vendedor}`}
                </span>
                <span className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onReimprimir(v)}
                    className="min-h-9 rounded-lg border border-linea px-2.5 text-xs font-medium text-tinta transition-colors hover:bg-bgsoft"
                  >
                    Reimprimir
                  </button>
                  <button
                    type="button"
                    onClick={() => onAnular(v)}
                    hidden={compacto}
                    className="min-h-9 rounded-lg border border-linea px-2.5 text-xs font-medium text-error transition-colors hover:bg-errorbg"
                  >
                    Anular
                  </button>
                </span>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
