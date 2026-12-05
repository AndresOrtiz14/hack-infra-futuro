import {
  ProductoRepository,
  type FiltroDeLaLista,
} from '../../domain/repositories/producto.repository';
import { llaveDeCategoria, palabrasDe } from '../../domain/busqueda-de-productos';
import {
  COLUMNAS_CON_RANGO,
  leerRangos,
  sinLasDelCosto,
  type ColumnaDeLaLista,
} from '../../domain/columnas-de-la-lista';
import { productoAListItem, type ProductoListItem } from './listar-productos-activos.use-case';

/** Cuántos productos trae una página si no se dice otra cosa. Los mismos 50 que mostraba "Ver más". */
export const POR_PAGINA = 50;
/** Lo más que se puede pedir de una vez: más que esto ya es bajarse el catálogo. */
export const MAXIMO_POR_PAGINA = 200;

export interface PedidoDePagina {
  /** Desde 1. */
  pagina?: number;
  porPagina?: number;
  /** Lo escrito en el buscador, tal cual. */
  buscar?: string;
  /** La categoría elegida, escrita de cualquier forma; vacía = todas. */
  categoria?: string;
  estado?: 'activos' | 'inactivos';
  /** La columna por la que se ordena; ausente = por nombre. */
  orden?: ColumnaDeLaLista;
  sentido?: 'sube' | 'baja';
  /** `precio:1000:2000,margen::15` (ver `domain/columnas-de-la-lista`). */
  rangos?: string;
  /** Quien pide puede ver el costo. Sin eso no ordena ni filtra por costo ni margen. */
  veElCosto?: boolean;
}

export interface PaginaDeProductos {
  productos: ProductoListItem[];
  /** La página que se devolvió: si se pidió una después de la última, es la última. */
  pagina: number;
  porPagina: number;
  /** Cuántas páginas hay con este filtro. Al menos 1, aunque no calce nada. */
  paginas: number;
  /** Cuántos productos calzan con la pestaña, la categoría y la búsqueda juntas. */
  total: number;
  /** Los activos y los inactivos del negocio, sin búsqueda ni categoría: los números de las pestañas. */
  activos: number;
  inactivos: number;
}

/** Un entero dentro de [mínimo, máximo], o `porDefecto` si lo que llegó no es un número. */
function entre(
  valor: number | undefined,
  minimo: number,
  maximo: number,
  porDefecto: number,
): number {
  if (valor === undefined || !Number.isFinite(valor)) return porDefecto;
  return Math.min(maximo, Math.max(minimo, Math.floor(valor)));
}

/**
 * LA PANTALLA PRODUCTOS, DE A UNA PÁGINA (26-11-2026).
 *
 * Hasta acá la pantalla se bajaba el catálogo entero y buscaba ella; con dos
 * mil productos andaba, con veinte mil no. Ahora pide la página que muestra,
 * y la búsqueda, la categoría y la pestaña las resuelve la base con las
 * mismas reglas que tenía la pantalla (`domain/busqueda-de-productos.ts`).
 *
 * `GET /productos` sigue devolviendo la lista entera: el mostrador busca lo
 * que lee la pistola en lo que ya tiene en pantalla y la necesita completa.
 */
export class ListarPaginaDeProductosUseCase {
  constructor(private readonly productos: ProductoRepository) {}

  async execute(pedido: PedidoDePagina = {}): Promise<PaginaDeProductos> {
    const porPagina = entre(pedido.porPagina, 1, MAXIMO_POR_PAGINA, POR_PAGINA);
    const categoria = llaveDeCategoria(pedido.categoria);
    const ordenes = pedido.orden === undefined ? [] : [{ columna: pedido.orden, sentido: pedido.sentido ?? 'sube' }];
    const rangos = leerRangos(pedido.rangos, COLUMNAS_CON_RANGO);
    const soloLoSuyo = pedido.veElCosto === false;
    const filtro: FiltroDeLaLista = {
      estado: pedido.estado ?? 'activos',
      palabras: palabrasDe(pedido.buscar ?? ''),
      categoria: categoria === '' ? null : categoria,
      orden: (soloLoSuyo ? sinLasDelCosto(ordenes) : ordenes)[0] ?? null,
      rangos: soloLoSuyo ? sinLasDelCosto(rangos) : rangos,
    };
    const cuantos = await this.productos.contarParaLaLista(filtro);
    const paginas = Math.max(1, Math.ceil(cuantos.calzan / porPagina));
    // Después de desactivar el único producto de la última página, la página
    // pedida ya no existe: se muestra la última que queda, no una vacía.
    const pagina = entre(pedido.pagina, 1, paginas, 1);
    const productos =
      cuantos.calzan === 0
        ? []
        : await this.productos.paginaDeLaLista(filtro, (pagina - 1) * porPagina, porPagina);
    return {
      productos: productos.map(productoAListItem),
      pagina,
      porPagina,
      paginas,
      total: cuantos.calzan,
      activos: cuantos.activos,
      inactivos: cuantos.inactivos,
    };
  }
}
