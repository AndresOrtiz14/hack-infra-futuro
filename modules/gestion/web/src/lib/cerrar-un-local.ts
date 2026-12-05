/**
 * CERRAR UN LOCAL NO ES UN BOTÓN MÁS: el equipo que está parado ahí deja de
 * poder vender, y el dueño deja de ver ese local en Caja y en el Resumen.
 * Antes se cerraba de un toque, sin preguntar nada.
 */
export function preguntaAntesDeCerrarLocal(nombre: string): string {
  return [
    `¿Cerrar ${nombre}?`,
    'Quien esté vendiendo ahí no va a poder seguir, y el local deja de aparecer para elegir.',
    'Su stock, sus ventas y su caja quedan guardados, y lo puedes reabrir cuando quieras.',
    'Si la caja de ese local está abierta, ciérrala antes contando el cajón: el sistema no te va a dejar cerrarlo así.',
  ].join('\n\n')
}

/**
 * SI EL SERVIDOR PREGUNTA POR LA MERCADERÍA (19-10-2026): el local tiene stock
 * y cerrarlo lo deja fuera de todo. El mensaje ya dice cuánto queda; esto
 * decide si hay que hacer la segunda pregunta en vez de mostrar un error.
 */
export function quedaMercaderia(codigo: string | null): boolean {
  return codigo === 'SUCURSAL_CON_STOCK'
}

/**
 * SI EL SERVIDOR PREGUNTA POR LA PLATA DE SU CAJA (24-10-2026): cerrado, nadie
 * abre turno ahí y esa plata deja de verse en el cuadre. El mensaje dice
 * cuánto queda y cómo sacarla.
 */
export function quedaPlata(codigo: string | null): boolean {
  return codigo === 'SUCURSAL_CON_PLATA_EN_CAJA'
}

/**
 * Lo que el servidor pregunta antes de cerrar, y qué se manda si se confirma:
 * puede preguntar por la mercadería y después por la plata.
 */
export function confirmacionDeCierre(
  codigo: string | null,
): { titulo: string; confirma: { aunConStock?: true; aunConPlata?: true } } | null {
  if (quedaMercaderia(codigo)) return { titulo: 'Le queda mercadería', confirma: { aunConStock: true } }
  if (quedaPlata(codigo)) return { titulo: 'Le queda plata en la caja', confirma: { aunConPlata: true } }
  return null
}
