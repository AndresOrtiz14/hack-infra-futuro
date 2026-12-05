import { inventarioApi, type ResumenMerma } from '../api/inventario'
import { useAuth } from '../lib/auth'
import { useFetch } from '../lib/useFetch'
import { cantidad, clp } from '../lib/format'
import { Card, ErrorBox, Loading } from './ui'
import { limitesDelPeriodo } from '../lib/guias-del-periodo'

/**
 * CUÁNTO SE PERDIÓ EN EL PERÍODO, Y CUÁNTA PLATA ERA.
 *
 * Solo se muestra si el negocio encendió el módulo de merma: a una botillería
 * no le sirve. Es LA pregunta que ese módulo existe para contestar. El panadero
 * sabe que tira producto todos los días, pero no cuánto le cuesta al mes, y sin
 * ese número no puede decidir cuánto producir.
 *
 * VIVE EN COMPONENTES porque lo muestran DOS pantallas: Reportes, donde es una
 * tarjeta más del mes, y Stock, que es donde la merma se registra y adonde
 * ahora llega el ítem "Mermas" del menú. Escrita dos veces, el día que cambie
 * cómo se valoriza lo perdido cambiaría en una sola y los dos números dejarían
 * de coincidir.
 */
export function MermaDelPeriodo({
  desde,
  hasta,
  /** Sin marco cuando ya está adentro de una tarjeta (en Stock). */
  sinTarjeta = false,
}: {
  desde: string
  hasta: string
  sinTarjeta?: boolean
}) {
  const { config } = useAuth()
  // La merma es parte de Stock desde el 24-10-2026: la ve el negocio que lleva
  // stock, sin un interruptor aparte.
  const encendido = (config?.modulosActivos ?? []).includes('inventario')
  const { data, loading, error } = useFetch<ResumenMerma>(
    () =>
      encendido
        ? inventarioApi.resumenMerma(limitesDelPeriodo(desde, hasta).desde, limitesDelPeriodo(desde, hasta).hasta)
        : Promise.resolve({ costoTotal: 0, productos: 0, detalle: [] }),
    [desde, hasta, encendido],
  )

  if (!encendido) return null

  const contenido = (
    <>
      {/* Sin título propio cuando lo mete otra pantalla: en Stock, arriba ya
          dice "Mermas" y su explicación, y dos encabezados seguidos diciendo lo
          mismo se leen como un error de armado. */}
      {!sinTarjeta && (
        <>
          <h2 className="mb-1 font-semibold">Lo que se perdió</h2>
          <p className="mb-4 text-sm text-gris">
            Producto que se venció, se rompió o no se vendió, valorizado al costo que tienes
            cargado.
          </p>
        </>
      )}

      {loading && <Loading />}
      {error !== null && <ErrorBox message={error} />}

      {data !== null && data.detalle.length === 0 && (
        <p className="text-sm text-gris">No registraste merma en este período.</p>
      )}

      {data !== null && data.detalle.length > 0 && (
        <>
          <div className="mb-4">
            <div className="text-sm text-gris">Perdido en el período</div>
            <div className="font-mono tabular-nums text-2xl font-medium text-error">
              {clp(data.costoTotal)}
            </div>
            <div className="mt-1 text-sm text-gris">
              {data.productos === 1 ? '1 producto' : `${data.productos} productos`}
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-linea bg-bgsoft/70 text-left text-sm font-medium uppercase tracking-[0.06em] text-grisclaro">
                <tr>
                  <th className="py-2 font-medium">Producto</th>
                  <th className="py-2 text-right font-medium">Cantidad</th>
                  <th className="py-2 text-right font-medium">Costo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-linea">
                {data.detalle.map((f) => (
                  <tr key={f.productoId}>
                    <td className="py-2">{f.nombre}</td>
                    <td className="py-2 text-right font-mono tabular-nums">{cantidad(f.cantidad)}</td>
                    <td className="py-2 text-right font-mono tabular-nums">
                      {f.costo === null ? <span className="text-gris">sin costo</span> : clp(f.costo)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  )

  if (sinTarjeta) return <div>{contenido}</div>
  return <Card className="mt-4 p-5">{contenido}</Card>
}
