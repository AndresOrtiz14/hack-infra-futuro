/**
 * LA MERCADERÍA NO ES UN GASTO DE "LO QUE QUEDÓ" (28-11-2026).
 *
 * "Lo que quedó" resta lo que costó lo vendido. La pantalla de Gastos invitaba
 * a anotar "la mercadería que pagaste", y el negocio nace con la categoría
 * "Mercadería": el pan del proveedor salía restado dos veces y el dueño creía
 * que perdía dinero. El servidor ya no resta esa categoría (la reconoce por el
 * nombre, igual que acá) y la pantalla manda la mercadería a Compras, que es
 * donde entra al stock con su costo.
 */

/** La misma regla del servidor: el nombre empieza con "mercader", con o sin tilde. */
export function esCategoriaDeMercaderia(nombre: string | null | undefined): boolean {
  const limpio = (nombre ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
  return limpio.startsWith('mercader')
}

/** Lo que dice Gastos vacío: qué se anota acá, y que la mercadería va en Compras. */
export const QUE_SE_ANOTA_EN_GASTOS =
  'La luz, el arriendo, los sueldos: lo que salga de la caja, anótalo acá para que el cierre cuadre. La mercadería que vendes va en Compras, así entra al stock con su costo.'

/** Lo que se dice al elegir la categoría Mercadería en un gasto. */
export const LA_MERCADERIA_VA_EN_COMPRAS =
  'La mercadería no se resta en Lo que quedó: ahí ya se resta lo que te costó lo vendido. Si la pagaste del cajón, anótala acá igual para que el cierre cuadre; para que entre al stock con su costo, anótala en Compras.'
