import { clp, porcentaje } from '../lib/format'
import { EL_MARGEN_ES_SIN_IVA, ordenarPorLoQueDeja, type PlatoQueDeja } from '../lib/que-deja'
import { Loading } from './ui'

/**
 * QUÉ DEJA CADA PLATO, del que menos deja al que más.
 *
 * Es el número que decide qué empujar y qué dejar de vender: el producto estrella
 * que no deja nada, y el que nadie pide pero deja el doble. Arriba va lo que hay
 * que mirar.
 *
 * Solo entran los platos CON receta: sin ella no hay costo, y mostrarlos en cero
 * los haría parecer los más rentables de todos.
 *
 * VIVE EN COMPONENTES y no adentro de Recetas, que es la pantalla que lo
 * muestra, para que la tabla se pueda reusar sin copiarla: el día que cambie
 * cómo se muestra lo que deja un producto, cambia acá.
 *
 * Los datos los pone quien llama, porque cada pantalla los pide por la puerta
 * que su módulo le permite (ver `lib/que-deja`). La cuenta la hace el servidor
 * en los dos casos, así que los números no pueden discrepar.
 */
export function QueDejaCadaPlato({
  platos,
  cargando = false,
}: {
  platos: PlatoQueDeja[]
  /** La pantalla todavía está esperando los números. */
  cargando?: boolean
}) {
  if (cargando) return <Loading />

  if (platos.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-gris">
        Todavía no hay nada con receta. Cárgale la receta a un producto y acá vas a ver cuánto te
        deja.
      </p>
    )
  }

  return (
    <div className="overflow-x-auto">
      {/* La MISMA frase que Productos, Reportes y Precio del día, para que el
          número se lea igual se entre por donde se entre. */}
      <p className="mb-2 text-sm text-gris">
        Del que menos te deja al que más. {EL_MARGEN_ES_SIN_IVA}
      </p>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-linea text-left text-sm font-medium text-gris">
            <th className="pb-2">Producto</th>
            <th className="pb-2 text-right">Te cuesta</th>
            <th className="pb-2 text-right">Lo vendes</th>
            <th className="pb-2 text-right">Te deja</th>
          </tr>
        </thead>
        <tbody>
          {ordenarPorLoQueDeja(platos).map((f) => (
            <tr key={f.id} className="border-b border-linea last:border-0">
              <td className="py-2">{f.nombre}</td>
              <td className="py-2 text-right font-mono tabular-nums">
                {f.costo === null ? <span className="text-grisclaro">?</span> : clp(f.costo)}
              </td>
              <td className="py-2 text-right font-mono tabular-nums">{clp(f.precio)}</td>
              <td className="py-2 text-right font-mono tabular-nums">
                {f.deja === null ? (
                  // QUÉ FALTA, no "no se pudo": el que lee esto tiene que saber
                  // adónde ir a cargar el dato que falta.
                  <span className="text-sm text-alerta">
                    {f.insumosSinCosto === 0
                      ? 'revisa las unidades'
                      : f.insumosSinCosto === 1
                        ? 'falta 1 costo'
                        : `faltan ${f.insumosSinCosto} costos`}
                  </span>
                ) : (
                  <span className={f.deja <= 0 ? 'text-error' : ''}>
                    {clp(f.deja)}
                    {f.margenPct !== null && (
                      <span className="ml-1 text-sm text-grisclaro">{porcentaje(f.margenPct)}</span>
                    )}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
