import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '@modules/catalogo/domain/repositories/producto.repository';
import { palabrasDe } from '@modules/catalogo/domain/busqueda-de-productos';
import {
  productoAListItem,
  type ProductoListItem,
} from '@modules/catalogo/application/producto/listar-productos-activos.use-case';
import {
  ORDEN_POR_NOMBRE,
  condicionDeLasPalabras,
  sinTildes,
} from '@modules/catalogo/infrastructure/persistence/typeorm/busqueda-de-productos.sql';
import {
  condicionDeLosRangos,
  ordenPorColumna,
} from '@modules/catalogo/infrastructure/persistence/typeorm/columnas-de-la-lista.sql';
import { leerRangos } from '@modules/catalogo/domain/columnas-de-la-lista';
import type { StockDTO } from '../../../application/consultar-stock.use-case';

/** Qué fichas se miran: todas, las que hay que reponer o las que tienen faltante. */
export type VistaDeStock = 'todas' | 'bajo' | 'negativo';
export const POR_PAGINA_DE_STOCK = 50;
export const MAXIMO_POR_PAGINA_DE_STOCK = 200;

export interface PedidoDePaginaDeStock {
  /** Desde 1. */
  pagina?: number;
  porPagina?: number;
  buscar?: string;
  vista?: VistaDeStock;
  /** La columna por la que se ordena; ausente = el faltante primero. */
  orden?: ColumnaDeStock;
  sentido?: 'sube' | 'baja';
  /** `stock:0:10` (ver `domain/columnas-de-la-lista` del catálogo). */
  rangos?: string;
}

/** Las columnas por las que se ordena Stock. Las que son un número también se filtran desde y hasta. */
export const COLUMNAS_DE_STOCK = ['nombre', 'stock', 'minimo', 'plata'] as const;
export type ColumnaDeStock = (typeof COLUMNAS_DE_STOCK)[number];
const COLUMNA_EN_SQL: Record<ColumnaDeStock, string> = {
  nombre: `${sinTildes('p.nombre')} COLLATE "C"`,
  stock: 'f.cantidad',
  minimo: 'f.minimo',
  // Lo que vale lo que está en góndola: el faltante no vale menos que cero.
  plata: 'greatest(f.cantidad, 0) * p.costo',
};

/** Las cuatro tarjetas de arriba de Stock, de todas las fichas: no cambian con la búsqueda ni la página. */
export interface ResumenDelStock {
  /** Cuántas fichas hay. */
  fichas: number;
  /** Lo que vale lo que está en góndola, al costo cargado (solo lo positivo y con costo). */
  plata: number;
  /** Las que están en o bajo su mínimo. */
  bajo: number;
  /** Las que están en cero. */
  sinStock: number;
  /** Las que tienen faltante: se vendió más de lo cargado. */
  negativos: number;
}

export interface PaginaDeStock {
  filas: Array<{ producto: ProductoListItem; stock: StockDTO }>;
  /** La que se devolvió: si se pidió una después de la última, es la última. */
  pagina: number;
  porPagina: number;
  /** Al menos 1. */
  paginas: number;
  /** Cuántas fichas calzan con la vista, la búsqueda y los rangos. */
  total: number;
  /** Lo que valen al costo las que calzan, todas y no solo la página: el total de la columna. */
  plata: number;
  resumen: ResumenDelStock;
}

/** La regla de `StockProducto.estaBajoMinimo`, sobre las fichas sumadas. */
const BAJO_MINIMO = '(f.minimo > 0 AND f.cantidad <= f.minimo)';
const CONDICION_DE_LA_VISTA: Record<VistaDeStock, string> = {
  todas: 'TRUE',
  bajo: BAJO_MINIMO,
  negativo: 'f.cantidad < 0',
};

function entre(valor: number | undefined, minimo: number, maximo: number, porDefecto: number): number {
  if (valor === undefined || !Number.isFinite(valor)) return porDefecto;
  return Math.min(maximo, Math.max(minimo, Math.floor(valor)));
}

/**
 * LA PANTALLA STOCK, DE A UNA PÁGINA (26-11-2026).
 *
 * La pantalla se bajaba todas las fichas y el catálogo entero, los cruzaba,
 * filtraba, ordenaba y sumaba en el navegador. Ahora lo hace la base y manda
 * la página que se mira, con las mismas reglas:
 *
 * - Las fichas del local elegido, o sumadas por producto en "Todos los
 *   locales" (el mínimo también se suma, como en `TypeOrmStockRepository.listar`).
 * - La búsqueda de la pantalla: sin tildes, palabras en cualquier orden, una
 *   sola también en los códigos; sin la categoría (ver `condicionDeLasPalabras`).
 * - Primero el faltante (es plata mal contada), después lo que hay que
 *   reponer, y el resto por nombre.
 * - El resumen de arriba sale de todas las fichas, no de la página.
 *
 * Cruza con `catalogo_productos` en SQL porque el filtro y el orden necesitan
 * el nombre y los códigos del producto; los productos de la página se arman
 * con el repositorio del catálogo, con la misma forma que `GET /productos`.
 */
@Injectable()
export class PaginaDeStockQuery {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly productos: ProductoRepository,
  ) {}

  async pagina(pedido: PedidoDePaginaDeStock = {}): Promise<PaginaDeStock> {
    const porPagina = entre(pedido.porPagina, 1, MAXIMO_POR_PAGINA_DE_STOCK, POR_PAGINA_DE_STOCK);
    const params: unknown[] = [TenantContext.currentTenantId()];
    const fichas = this.fichasDelLocal(params);
    const calzan = `${CONDICION_DE_LA_VISTA[pedido.vista ?? 'todas']} AND ${condicionDeLasPalabras(
      palabrasDe(pedido.buscar ?? ''),
      params,
      { conCategoria: false },
    )} AND ${condicionDeLosRangos(
      leerRangos(pedido.rangos, ['stock', 'minimo', 'plata'] as const),
      COLUMNA_EN_SQL,
      params,
    )}`;
    const desdeLasFichas = `WITH fichas AS (${fichas})
      SELECT %s
        FROM fichas f
        JOIN catalogo_productos p ON p.id = f.producto_id AND p.tenant_id = $1`;

    const [cuantos] = await this.dataSource.query<
      Array<ResumenDelStock & { calzan: number; plataQueCalza: number }>
    >(
      desdeLasFichas.replace(
        '%s',
        `count(*)::int AS fichas,
         coalesce(sum(f.cantidad * p.costo) FILTER (WHERE f.cantidad > 0 AND p.costo IS NOT NULL), 0)::float8 AS plata,
         count(*) FILTER (WHERE ${BAJO_MINIMO})::int AS bajo,
         count(*) FILTER (WHERE f.cantidad = 0)::int AS "sinStock",
         count(*) FILTER (WHERE f.cantidad < 0)::int AS negativos,
         count(*) FILTER (WHERE ${calzan})::int AS calzan,
         coalesce(sum(f.cantidad * p.costo) FILTER (WHERE f.cantidad > 0 AND p.costo IS NOT NULL AND ${calzan}), 0)::float8
           AS "plataQueCalza"`,
      ),
      params,
    );
    const paginas = Math.max(1, Math.ceil(cuantos.calzan / porPagina));
    const pagina = entre(pedido.pagina, 1, paginas, 1);

    const filas =
      cuantos.calzan === 0
        ? []
        : await this.dataSource.query<Array<{ producto_id: string; cantidad: number; minimo: number }>>(
            `${desdeLasFichas.replace('%s', 'f.producto_id, f.cantidad::float8 AS cantidad, f.minimo::float8 AS minimo')}
              WHERE ${calzan}
              ORDER BY ${ordenPorColumna(
                pedido.orden === undefined ? null : { columna: pedido.orden, sentido: pedido.sentido ?? 'sube' },
                COLUMNA_EN_SQL,
                `(f.cantidad < 0) DESC, ${BAJO_MINIMO} DESC, ${ORDEN_POR_NOMBRE}`,
              )}
              LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
            [...params, porPagina, (pagina - 1) * porPagina],
          );
    const productos = new Map(
      (await this.productos.buscarPorIds(filas.map((f) => UniqueEntityId.desde(f.producto_id)))).map((p) => [
        p.id.toString(),
        productoAListItem(p),
      ]),
    );

    const { calzan: total, plataQueCalza: plata, ...resumen } = cuantos;
    return {
      filas: filas.flatMap((f) => {
        const producto = productos.get(f.producto_id);
        if (producto === undefined) return [];
        const stock: StockDTO = {
          productoId: f.producto_id,
          cantidad: f.cantidad,
          stockMinimo: f.minimo,
          bajoMinimo: f.minimo > 0 && f.cantidad <= f.minimo,
        };
        return [{ producto, stock }];
      }),
      pagina,
      porPagina,
      paginas,
      total,
      plata,
      resumen,
    };
  }

  /**
   * Las fichas por producto: las del local, o sumadas en "Todos los locales".
   * Con un local hay una por producto y la suma es ella misma.
   */
  private fichasDelLocal(params: unknown[]): string {
    const sucursalId = SucursalContext.filtro();
    let donde = 's.tenant_id = $1';
    if (sucursalId !== null) {
      params.push(sucursalId);
      donde += ` AND s.sucursal_id = $${params.length}`;
    }
    return `SELECT s.producto_id, SUM(s.saldo_actual) AS cantidad, SUM(s.stock_minimo) AS minimo
              FROM inventario_stocks s
             WHERE ${donde}
             GROUP BY s.producto_id`;
  }
}
