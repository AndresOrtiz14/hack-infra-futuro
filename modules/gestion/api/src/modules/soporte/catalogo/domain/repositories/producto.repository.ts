import type { ColumnaDeLaLista, OrdenPorColumna, RangoDeColumna } from '../columnas-de-la-lista';
import type { OrigenDelCosto } from '../events/costo-actualizado.event';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Producto } from '../entities/producto.entity';
import { CodigoProducto } from '../value-objects/codigo-producto.vo';

/** Qué pasó con la ponderación. Ninguno de los cuatro es un error del cliente. */
/** Qué pasó al intentar deshacer el aporte de una compra anulada al costo. */
export type ResultadoReversionDelCosto =
  | { estado: 'revertido'; productoId: string; costoAnterior: number; costoNuevo: number }
  | { estado: 'ya-revertido' }
  /** La compra nunca movió el costo (o no se ponderó): no hay nada que deshacer. */
  | { estado: 'sin-aporte' }
  | {
      estado: 'no-se-puede';
      productoId: string;
      motivo: 'no-cambio-el-costo' | 'cambio-despues' | 'era-el-primer-costo';
    };

export type ResultadoCostoDeCompra =
  | 'aplicado'
  | 'ya-aplicado'
  | 'sin-cambio'
  | 'producto-no-encontrado';

/**
 * Puerto de persistencia del catálogo global del tenant. La implementación
 * (infrastructure) aísla por tenant; acá el contrato es agnóstico.
 * `existeCodigo` sostiene la unicidad del código por tenant (RN-03).
 */
export abstract class ProductoRepository {
  abstract guardar(producto: Producto): Promise<void>;

  /**
   * Varios productos en UNA transacción, en ese orden: o quedan todos o no
   * queda ninguno. Lo usa juntar dos fichas en una, donde los códigos pasan de
   * una a la otra.
   */
  abstract guardarJuntos(productos: Producto[]): Promise<void>;

  /** El producto con ese SKU (sin importar mayúsculas), o `null`. Incluye los desactivados. */
  abstract buscarPorSku(sku: string): Promise<Producto | null>;

  /**
   * La sección crítica del COSTO: lee la fila del producto CON LOCK, chequea
   * la marca de la referencia ADENTRO del lock, corre `aplicar` sobre lo
   * recién leído, y escribe SOLO el costo más su renglón de historial (con la
   * referencia) en UNA transacción. Mismo patrón que
   * `StockRepository.aplicarMovimientoAtomico`.
   *
   * POR QUÉ: la ponderación por compra leía el producto sin lock, calculaba y
   * reescribía la fila ENTERA. Dos facturas cargadas a la vez se pisaban el
   * costo (y de paso pisaban un cambio de precio hecho en ese instante), y el
   * reintento de una compra caída entre el commit del stock y el costo o no
   * recalculaba nunca, o recalculaba dos veces. La marca en el historial —
   * escrita en la MISMA transacción — es lo que hace al reintento seguro.
   *
   * El renglón del historial lo escribe ESTA transacción, no el handler de
   * `producto.costo-actualizado`: por eso acá el evento del agregado se
   * consume sin publicarse (publicarlo duplicaría el renglón). El handler
   * queda para los cambios manuales, que no llevan referencia.
   *
   * CONTRATO DE `aplicar`: cálculo en memoria y nada más, igual que en stock.
   *
   * `sin-cambio` = la ponderación dio el mismo costo que ya estaba (mismo
   * proveedor, misma lista de precios). NO se escribe el costo, pero SÍ se
   * escribe la marca si vino `referenciaId`, con el renglón marcado como
   * "sin cambio" para que el historial visible siga contando solo los cambios
   * de verdad.
   *
   * Que la marca se escriba igual no es prolijidad: sin ella, la reentrega
   * tardía de esa compra —evento pendiente porque otra línea de la misma
   * factura falló, y en el medio otra compra movió el costo— vuelve a ponderar
   * mezclando el saldo previo de una época con el costo de otra, y hace
   * retroceder el costo al precio viejo (revisión adversaria del 25-08).
   */
  abstract aplicarCostoDeCompraAtomico(
    productoId: UniqueEntityId,
    referenciaId: string | null,
    aplicar: (producto: Producto) => void,
    /** De dónde sale el costo nuevo, para el historial. Por defecto la compra. */
    origen?: OrigenDelCosto,
  ): Promise<ResultadoCostoDeCompra>;
  /**
   * Deshace el aporte al costo de la línea de compra con esa referencia
   * (`compra:{facturaId}:{índice}`), bajo el candado del producto, si se puede
   * saber con certeza (ver `decidirReversionDelCosto`). Escribe el costo y su
   * renglón de historial con la referencia `anulacion:{referencia}`, que es la
   * marca de idempotencia: la reentrega del evento no revierte dos veces.
   */
  abstract revertirCostoDeCompraAtomico(referenciaCompra: string): Promise<ResultadoReversionDelCosto>;
  abstract buscarPorId(id: UniqueEntityId): Promise<Producto | null>;
  abstract buscarPorCodigo(codigo: CodigoProducto): Promise<Producto | null>;
  abstract listarActivos(): Promise<Producto[]>;
  /** Catálogo completo del tenant, incluidos los desactivados (para reactivarlos desde la UI). */
  abstract listarTodos(): Promise<Producto[]>;
  /**
   * ¿Otro producto del tenant ya usa ese código? (RN-03)
   *
   * `exceptoId` deja fuera al que se está editando: guardar un producto sin
   * tocarle el código no puede fallar por chocar consigo mismo.
   *
   * Cuenta también los DESACTIVADOS, a propósito: el código de barras del
   * envase sigue siendo el mismo aunque el producto esté oculto, y dejar que
   * dos fichas lo compartan rompe la búsqueda por lector. Lo que sí hace falta
   * es decirlo con claridad, y de eso se ocupa `buscarPorCodigo`.
   */
  abstract existeCodigo(codigo: CodigoProducto, exceptoId?: UniqueEntityId): Promise<boolean>;
  // Los códigos de las PRESENTACIONES (la caja, el six-pack) cuentan como de su
  // producto: viven en la misma tabla que los alternativos.

  /**
   * LA LISTA DE PRODUCTOS DE A UNA PÁGINA (26-11-2026).
   *
   * Cuántos hay: los activos y los inactivos del negocio (los números de las
   * pestañas, sin búsqueda ni categoría) y cuántos calzan con el filtro entero.
   * La búsqueda sigue las reglas de `domain/busqueda-de-productos.ts`.
   */
  abstract contarParaLaLista(filtro: FiltroDeLaLista): Promise<CuantosHayEnLaLista>;

  /**
   * Los productos que calzan con el filtro, en el orden de `compararPorColumna`,
   * saltándose los primeros `desde` y como mucho `cuantos`.
   */
  abstract paginaDeLaLista(filtro: FiltroDeLaLista, desde: number, cuantos: number): Promise<Producto[]>;

  /**
   * Cada forma en que se escribió una categoría (sin los espacios de las
   * puntas) y en cuántos productos, activos o no. Las vacías no vienen.
   */
  abstract categoriasEscritas(): Promise<Array<{ texto: string; productos: number }>>;

  /**
   * Varios productos por su id, activos o no, en el orden de los ids. Los que
   * no existen (o son de otro negocio) no vienen. Lo usa la lista de Stock de
   * a una página: la base decide qué fichas van y en qué orden, y esto trae sus
   * productos de una vez.
   */
  abstract buscarPorIds(ids: UniqueEntityId[]): Promise<Producto[]>;
}

/** Qué productos entran en la lista. Las palabras y la categoría llegan ya normalizadas. */
export interface FiltroDeLaLista {
  estado: 'activos' | 'inactivos';
  /** Lo buscado, pasado por `palabrasDe`. Vacío = sin búsqueda. */
  palabras: string[];
  /** La llave de la categoría (`llaveDeCategoria`), o `null` para todas. */
  categoria: string | null;
  /** Por qué columna se ordena; `null` o ausente = por nombre. */
  orden?: OrdenPorColumna<ColumnaDeLaLista> | null;
  /** Entre qué números tiene que estar cada columna. */
  rangos?: Array<RangoDeColumna<ColumnaDeLaLista>>;
}

export interface CuantosHayEnLaLista {
  activos: number;
  inactivos: number;
  /** Los que calzan con el estado, la categoría y la búsqueda juntos. */
  calzan: number;
}
