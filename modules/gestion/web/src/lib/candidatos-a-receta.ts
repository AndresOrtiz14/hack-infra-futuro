/**
 * QUÉ PRODUCTOS VAN EN LA LISTA DE RECETAS.
 *
 * Salen de tres lados, y un producto puede estar en varios a la vez:
 *  - los que tienen receta (`GET /recetas`), que es la lista de verdad;
 *  - los que el servidor marca para revisar (receta y stock propio, sin
 *    ninguna producción anotada);
 *  - los marcados "se arma en el momento", que llevan receta aunque todavía
 *    no se la hayan escrito.
 *
 * Se juntan sin repetir, y solo entra lo que está en el catálogo: el editor de
 * la receta se abre con el producto, y un id que el catálogo no trae (uno
 * desactivado, o un catálogo que no cargó) no tiene ficha que abrir. Van por
 * nombre, para que la lista no se reordene sola de una carga a la otra.
 *
 * Vive en `lib` y no adentro de la pantalla para poder probar la regla sola:
 * que el pan con receta y producción anotada no desaparezca, y que nada salga
 * dos veces.
 */
export function candidatosAReceta<P extends { id: string; nombre: string; sePrepara?: boolean }>(
  productos: readonly P[],
  conReceta: readonly { productoId: string }[],
  paraRevisar: readonly { productoId: string }[],
): P[] {
  const ids = new Set([...conReceta, ...paraRevisar].map((p) => p.productoId))
  const vistos = new Set<string>()
  return productos
    .filter((p) => {
      if (vistos.has(p.id)) return false
      if (p.sePrepara !== true && !ids.has(p.id)) return false
      vistos.add(p.id)
      return true
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
}
