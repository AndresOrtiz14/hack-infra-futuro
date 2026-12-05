/**
 * Qué queda escrito en el buscador de Vender al cancelar "Esto todavía no está
 * cargado".
 *
 * Si el modal se abrió porque la pistola leyó un código que no existe, ese
 * código sigue en el buscador: dejarlo ahí hace que la próxima lectura se pegue
 * detrás y no encuentre nada. Se limpia. Si se abrió a mano ("Agregar sin
 * código"), lo que el cajero estaba escribiendo no tiene que ver con el modal y
 * se respeta.
 */
export function buscadorTrasCancelarAlta(buscador: string, textoDelAlta: string | null): string {
  return textoDelAlta ? '' : buscador
}
