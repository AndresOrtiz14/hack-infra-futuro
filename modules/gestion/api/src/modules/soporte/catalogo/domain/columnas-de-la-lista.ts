import { ordenDeLaLista } from './busqueda-de-productos';

/**
 * ORDENAR Y FILTRAR POR COLUMNA, COMO EN UNA PLANILLA (03-12-2026).
 *
 * Con la lista de a una página en el servidor, la pantalla no puede ordenar ni
 * filtrar sola: tiene 15 productos de dos mil. "Cuáles dejan menos" o "los que
 * cuestan más de $5.000" los contesta la base, y acá están las reglas.
 *
 * Los rangos viajan en un solo texto, `precio:1000:2000,margen::15`: la columna,
 * desde y hasta, cualquiera de los dos vacío. Lo que no se entiende se ignora.
 */

/** Las columnas por las que se ordena la lista de Productos. */
export const COLUMNAS_DE_LA_LISTA = ['nombre', 'codigo', 'categoria', 'precio', 'costo', 'margen'] as const;
export type ColumnaDeLaLista = (typeof COLUMNAS_DE_LA_LISTA)[number];

/** Las que son un número, y por eso se filtran desde y hasta. */
export const COLUMNAS_CON_RANGO = ['precio', 'costo', 'margen'] as const;

/** Las que dicen lo que el negocio paga: quien no ve el costo no ordena ni filtra por ellas. */
const DICEN_EL_COSTO: readonly string[] = ['costo', 'margen'];

export interface OrdenPorColumna<C extends string> {
  columna: C;
  sentido: 'sube' | 'baja';
}

export interface RangoDeColumna<C extends string> {
  columna: C;
  desde: number | null;
  hasta: number | null;
}

/** Cómo se escribe `rangos`: una o más `columna:desde:hasta` separadas por coma. */
export const FORMA_DE_LOS_RANGOS = /^[a-z]+:-?\d*(\.\d+)?:-?\d*(\.\d+)?(,[a-z]+:-?\d*(\.\d+)?:-?\d*(\.\d+)?)*$/;

/** Los rangos escritos, solo los de las columnas que se pueden filtrar y que limitan algo. */
export function leerRangos<C extends string>(
  texto: string | undefined,
  columnas: readonly C[],
): Array<RangoDeColumna<C>> {
  const numero = (t: string | undefined) => {
    if (t === undefined || t.trim() === '') return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  };
  return (texto ?? '').split(',').flatMap((parte) => {
    const [nombre, desde, hasta] = parte.split(':');
    const columna = columnas.find((c) => c === nombre);
    const rango = { desde: numero(desde), hasta: numero(hasta) };
    if (columna === undefined || (rango.desde === null && rango.hasta === null)) return [];
    return [{ columna, ...rango }];
  });
}

/** Sin las columnas del costo, para quien no lo puede ver: ordenar por costo también lo cuenta. */
export function sinLasDelCosto<C extends string, T extends { columna: C }>(pedidos: readonly T[]): T[] {
  return pedidos.filter((p) => !DICEN_EL_COSTO.includes(p.columna));
}

/** Lo que se mira de un producto para ordenarlo o filtrarlo. */
export interface ProductoDeLaLista {
  id: string;
  nombre: string;
  codigo: string | null;
  categoria: string | null;
  precio: number;
  costo: number | null;
  exento: boolean;
}

/**
 * El margen sobre el costo, en porcentaje entero y sin IVA. `null` sin costo.
 * La misma cuenta que muestra la pantalla (`margenSobreElCosto` de
 * `lib/que-deja` del front): si la base redondeara distinto, "hasta 15 %"
 * traería productos que en la columna dicen 16 %.
 */
export function margenDelProducto(p: Pick<ProductoDeLaLista, 'precio' | 'costo' | 'exento'>): number | null {
  if (p.costo === null || p.costo <= 0) return null;
  const neto = p.exento ? p.precio : Math.round(p.precio / 1.19);
  return Math.round(((neto - p.costo) / p.costo) * 100);
}

function valorDe(p: ProductoDeLaLista, columna: ColumnaDeLaLista): string | number | null {
  const texto = (t: string | null) => (t === null || t.trim() === '' ? null : t);
  if (columna === 'codigo') return texto(p.codigo);
  if (columna === 'margen') return margenDelProducto(p);
  if (columna === 'precio' || columna === 'costo') return p[columna];
  const limpio = texto(p[columna]);
  return limpio === null
    ? null
    : limpio.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/**
 * El orden de la lista por una columna. Lo que no tiene el dato va al final en
 * los dos sentidos (un producto sin costo no es "el de menor costo"), y los
 * empates van por nombre, para que pasar de página no repita ni salte.
 */
export function compararPorColumna(orden: OrdenPorColumna<ColumnaDeLaLista> | null) {
  return (a: ProductoDeLaLista, b: ProductoDeLaLista): number => {
    if (orden !== null) {
      const va = valorDe(a, orden.columna);
      const vb = valorDe(b, orden.columna);
      if ((va === null) !== (vb === null)) return va === null ? 1 : -1;
      if (va !== null && vb !== null && va !== vb) return (va < vb ? -1 : 1) * (orden.sentido === 'sube' ? 1 : -1);
    }
    return ordenDeLaLista(a, b);
  };
}

/** ¿Está el producto dentro de todos los rangos? Sin el dato no entra en ninguno. */
export function dentroDeLosRangos(
  p: ProductoDeLaLista,
  rangos: ReadonlyArray<RangoDeColumna<ColumnaDeLaLista>>,
): boolean {
  return rangos.every(({ columna, desde, hasta }) => {
    const valor = valorDe(p, columna);
    if (typeof valor !== 'number') return false;
    return (desde === null || valor >= desde) && (hasta === null || valor <= hasta);
  });
}
