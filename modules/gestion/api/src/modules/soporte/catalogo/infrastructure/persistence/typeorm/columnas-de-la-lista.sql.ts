import type { ColumnaDeLaLista, OrdenPorColumna, RangoDeColumna } from '../../../domain/columnas-de-la-lista';
import { ORDEN_POR_NOMBRE, sinTildes } from './busqueda-de-productos.sql';

/**
 * LAS REGLAS DE `domain/columnas-de-la-lista.ts`, EN SQL.
 *
 * Las usan Productos y Stock, cada una con sus columnas: acá no entra nada de
 * lo que escribió la persona salvo los números, que van como parámetros. El
 * nombre de la columna elige una expresión de esta tabla, nunca se pega.
 */

/** Lo que vale cada columna de Productos, sobre `catalogo_productos p`. */
export const COLUMNAS_DE_PRODUCTOS: Record<ColumnaDeLaLista, string> = {
  nombre: `${sinTildes('p.nombre')} COLLATE "C"`,
  codigo: `nullif(btrim(p.codigo), '') COLLATE "C"`,
  categoria: `nullif(${sinTildes('btrim(p.categoria)')}, '') COLLATE "C"`,
  precio: 'p.precio',
  costo: 'p.costo',
  // `floor(x + 0.5)` y no `round`: así redondea `Math.round` también bajo cero.
  margen: `CASE WHEN p.costo > 0 THEN floor(
      ((CASE WHEN p.tasa_iva_default = '0' THEN p.precio ELSE round(p.precio / 1.19) END) - p.costo) * 100.0 / p.costo + 0.5) END`,
};

/** El ORDER BY por una columna: lo que no tiene el dato al final, y los empates por nombre. */
export function ordenPorColumna<C extends string>(
  orden: OrdenPorColumna<C> | null | undefined,
  columnas: Record<C, string>,
  sinOrden = ORDEN_POR_NOMBRE,
): string {
  if (orden === null || orden === undefined) return sinOrden;
  return `${columnas[orden.columna]} ${orden.sentido === 'sube' ? 'ASC' : 'DESC'} NULLS LAST, ${ORDEN_POR_NOMBRE}`;
}

/** Los rangos como condición. Suma sus números a `params` y los nombra por número. Sin rangos, `TRUE`. */
export function condicionDeLosRangos<C extends string>(
  rangos: ReadonlyArray<RangoDeColumna<C>>,
  columnas: Record<C, string>,
  params: unknown[],
): string {
  const partes = rangos.flatMap(({ columna, desde, hasta }) =>
    [
      { signo: '>=', numero: desde },
      { signo: '<=', numero: hasta },
    ].flatMap(({ signo, numero }) => {
      if (numero === null) return [];
      params.push(numero);
      // En la lista de a una página esto va dentro de un FILTER: sin el dato es "no", no "no sé".
      return [`coalesce((${columnas[columna]}) ${signo} $${params.length}::numeric, FALSE)`];
    }),
  );
  return partes.length === 0 ? 'TRUE' : partes.join(' AND ');
}
