/**
 * SI HAY MÓDULOS SIN GUARDAR: lo marcado en pantalla contra lo que quedó
 * guardado la última vez.
 *
 * POR QUÉ: antes era una marca que se prendía al tocar una casilla y nadie
 * apagaba después de guardar bien. Tras "Módulos actualizados" seguía diciendo
 * "Tienes cambios sin guardar", y el comerciante no sabía si había quedado.
 * Comparando, prender y volver a apagar lo mismo tampoco cuenta como cambio.
 */
export function hayCambiosEnModulos(guardados: ReadonlySet<string>, marcados: ReadonlySet<string>): boolean {
  if (guardados.size !== marcados.size) return true
  for (const clave of marcados) if (!guardados.has(clave)) return true
  return false
}
