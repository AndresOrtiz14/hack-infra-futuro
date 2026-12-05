import { useRecorrido } from './contexto'

/**
 * LA INVITACIÓN EN VENDER: una línea sobre el buscador, no una ventana.
 *
 * En el mostrador puede haber alguien atendiendo con un cliente adelante, y
 * una ventana que tapa el buscador en ese momento es lo peor que se le puede
 * hacer. La línea se lee cuando hay un rato, y "Ahora no" la saca para siempre.
 */
export function OfertaDelRecorrido() {
  const recorrido = useRecorrido()
  if (recorrido === null || !recorrido.ofrecerEnElMostrador) return null
  const { minutos } = recorrido
  return (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 rounded-lg border border-linea bg-white py-0.5 pl-4 pr-1 text-sm print:hidden">
      <span className="py-2 text-gris">
        ¿Primera vez? Te enseñamos a usarlo en {minutos} {minutos === 1 ? 'minuto' : 'minutos'}.
      </span>
      <span className="flex items-center gap-1">
        <button
          type="button"
          onClick={recorrido.elegir}
          className="min-h-11 rounded-lg px-3 font-medium text-acento transition-colors hover:bg-bgsoft"
        >
          Empezar
        </button>
        <button
          type="button"
          onClick={recorrido.ahoraNo}
          className="min-h-11 rounded-lg px-3 text-gris transition-colors hover:bg-bgsoft hover:text-tinta"
        >
          Ahora no
        </button>
      </span>
    </div>
  )
}
