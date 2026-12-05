import { EntityManager } from 'typeorm';

/** La ficha base en que quedó una ficha juntada, y cuánto de la base trae una de la vieja. */
export interface FichaBase {
  productoId: string;
  /** 6 latas por six-pack: un movimiento de 1 en la vieja es de 6 en la base. */
  factor: number;
}

/**
 * EN QUÉ FICHA QUEDÓ CADA PRODUCTO JUNTADO (revisión del 24-10).
 *
 * Juntar el six-pack cargado aparte con la lata deja la ficha vieja inactiva y
 * anota en el catálogo en qué producto quedó y con qué equivalencia. Lo que
 * después sigue apuntando a la vieja —la nota de crédito de una boleta de
 * antes, el traspaso que iba en camino, la receta que usaba el saco, el pedido
 * tomado antes de juntar— tiene que mover la base, convertido: si no, mueve una
 * ficha que ya nadie ve.
 *
 * Lee la tabla del catálogo sin escribirla, como el nombre de los avisos de
 * stock bajo. Sigue la cadena si alguien juntó una base que a su vez se juntó
 * (hoy el catálogo no lo deja, pero una cadena sin seguir sería stock perdido),
 * con un tope por si se armara un círculo. Devuelve solo los que se juntaron.
 */
export async function fichasBase(
  manager: EntityManager,
  tenantId: string,
  productoIds: readonly string[],
): Promise<Map<string, FichaBase>> {
  const enlaces = new Map<string, FichaBase>();
  let porMirar = [...new Set(productoIds)];
  for (let vuelta = 0; vuelta < 5 && porMirar.length > 0; vuelta++) {
    const filas: Array<{ id: string; juntado_en_id: string; juntado_equivalencia: string }> = await manager.query(
      `SELECT id, juntado_en_id, juntado_equivalencia
         FROM catalogo_productos
        WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND juntado_en_id IS NOT NULL`,
      [tenantId, porMirar],
    );
    porMirar = [];
    for (const f of filas) {
      const factor = Number(f.juntado_equivalencia);
      if (!Number.isFinite(factor) || factor <= 0) continue;
      enlaces.set(f.id, { productoId: f.juntado_en_id, factor });
      if (!enlaces.has(f.juntado_en_id)) porMirar.push(f.juntado_en_id);
    }
  }
  const resultado = new Map<string, FichaBase>();
  for (const id of new Set(productoIds)) {
    let actual = enlaces.get(id);
    if (actual === undefined) continue;
    const vistos = new Set([id]);
    let factor = actual.factor;
    while (enlaces.has(actual.productoId) && !vistos.has(actual.productoId)) {
      vistos.add(actual.productoId);
      const siguiente: FichaBase = enlaces.get(actual.productoId) as FichaBase;
      factor *= siguiente.factor;
      actual = siguiente;
    }
    resultado.set(id, { productoId: actual.productoId, factor });
  }
  return resultado;
}
