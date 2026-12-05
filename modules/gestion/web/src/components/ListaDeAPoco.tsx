import { cuantosHay, textoDeVerMas, type Tramo } from '../lib/de-a-poco'

/**
 * CUÁNTOS HAY, ARRIBA DE LA LISTA.
 *
 * Con la lista cortada de a 50, la pantalla tiene que decir cuántos son de
 * verdad: si no, el que ve 50 filas cree que tiene 50 productos. Y al buscar,
 * cuántos calzaron de cuántos, para saber si la búsqueda dejó afuera algo.
 * Se anuncia en voz baja a los lectores de pantalla cuando cambia.
 */
export function CuantosHay({
  calzan,
  total,
  palabras,
}: {
  calzan: number
  total: number
  palabras: { singular: string; plural: string }
}) {
  return (
    <p aria-live="polite" className="px-4 pb-2 pt-3 text-xs text-gris">
      {cuantosHay(calzan, total, palabras)}
    </p>
  )
}

/**
 * EL BOTÓN DEL FINAL: grande, a todo el ancho y diciendo cuántos faltan. Al
 * tocarlo el foco se queda en él y las filas nuevas aparecen arriba, así que
 * con el teclado se sigue de corrido.
 */
export function VerMas({ tramo, onClick }: { tramo: Pick<Tramo<unknown>, 'quedan' | 'siguiente'>; onClick: () => void }) {
  if (tramo.quedan <= 0) return null
  return (
    <div className="border-t border-linea p-3">
      <button
        type="button"
        onClick={onClick}
        className="min-h-12 w-full rounded-lg border border-linea bg-white px-4 text-sm font-medium text-acento transition-colors hover:bg-bgsoft"
      >
        {textoDeVerMas(tramo)}
      </button>
    </div>
  )
}
