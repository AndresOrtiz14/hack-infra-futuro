/**
 * LA CATEGORÍA COMO ESTANTE.
 *
 * "Cervezas", "Whisky", "Confites": es texto libre en el catálogo, y acá se
 * convierte en la fila de botones que el cajero toca para mirar un estante de a
 * uno. Es lo que hace la persona cuando el cliente señala una botella y no
 * sabe cómo se llama: no escribe, mira el estante.
 *
 * Dos reglas que valen para el POS y para la pantalla de Productos:
 *
 * - Las categorías salen de los productos que HAY, no de una lista aparte:
 *   así nunca aparece un estante vacío y el que carga "Vaper" el primer día ya
 *   lo ve como botón.
 * - "lacteos" y "Lácteos" son EL MISMO estante. La categoría es texto libre y
 *   se escribe distinto cada día; dos botones para lo mismo parten la góndola
 *   en dos y el cajero no encuentra la mitad de los productos. Se agrupan
 *   ignorando mayúsculas y tildes, y se muestra la versión mejor escrita.
 * - Van en orden alfabético, y los productos de un estante también. El
 *   estante se mira como se mira una góndola, y el orden fijo es lo que deja
 *   que la mano aprenda dónde está cada cosa.
 */

interface ConCategoria {
  nombre: string
  categoria?: string | null
}

/** La misma categoría escrita de cualquier forma cae en esta llave. */
function llaveDeCategoria(categoria: string | null | undefined): string {
  return (categoria ?? '')
    .trim()
    .toLocaleLowerCase('es')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

/**
 * Cuál de las formas escritas se muestra: la que se ve mejor escrita, que casi
 * siempre es la que la persona escribió con calma ("Lácteos" antes que
 * "lacteos"). Gana la que empieza con mayúscula, después la que tiene tildes,
 * después la que más productos tiene, y entre iguales la primera alfabética.
 */
function puntaje(texto: string): number {
  return (/^[A-ZÁÉÍÓÚÑÜ]/.test(texto) ? 2 : 0) + (/[áéíóúñü]/i.test(texto) ? 1 : 0)
}

/** Las categorías distintas del catálogo, ordenadas como las lee la gente. */
export function categoriasDe<T extends ConCategoria>(productos: T[]): string[] {
  const veces = new Map<string, Map<string, number>>()
  for (const p of productos) {
    const texto = (p.categoria ?? '').trim()
    const llave = llaveDeCategoria(texto)
    if (llave === '') continue
    const formas = veces.get(llave) ?? new Map<string, number>()
    formas.set(texto, (formas.get(texto) ?? 0) + 1)
    veces.set(llave, formas)
  }
  return [...veces.values()]
    .map((formas) =>
      [...formas.entries()].sort(
        (a, b) =>
          puntaje(b[0]) - puntaje(a[0]) || b[1] - a[1] || a[0].localeCompare(b[0], 'es'),
      )[0][0],
    )
    .sort((a, b) => a.localeCompare(b, 'es'))
}

/** Si dos categorías escritas a mano son la misma ("lacteos" y "Lácteos", sí). */
export function mismaCategoria(a: string | null | undefined, b: string | null | undefined): boolean {
  return llaveDeCategoria(a) === llaveDeCategoria(b)
}

/** Los productos de un estante, en el orden en que se leen. */
export function productosDeCategoria<T extends ConCategoria>(productos: T[], categoria: string): T[] {
  const buscada = llaveDeCategoria(categoria)
  return productos
    .filter((p) => llaveDeCategoria(p.categoria) === buscada)
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
}
