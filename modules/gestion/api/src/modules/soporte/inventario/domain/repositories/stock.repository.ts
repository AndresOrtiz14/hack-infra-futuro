import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { StockProducto } from '../entities/stock-producto.entity';
import { MovimientoStock } from '../entities/movimiento-stock.entity';

/** Qué pasó al intentar mover el stock. Ninguno de los tres es un error del cliente. */
export type ResultadoMovimientoStock =
  | { estado: 'aplicado'; stock: StockProducto }
  | {
      estado: 'ya-aplicado';
      /**
       * Los números del movimiento que YA estaba, leídos bajo el mismo lock.
       *
       * Existen por el reintento de una compra: si el proceso se cae entre el
       * commit del movimiento y el recálculo del costo, la reentrega sale por
       * acá — y sin estos números el costo no se podía recalcular NUNCA, porque
       * el saldo previo de ESA entrada solo se conoce mirando el movimiento
       * original (`cantidadResultante - cantidad`).
       */
      movimiento: { cantidad: number; cantidadResultante: number };
      /**
       * El saldo que la ficha tiene AHORA, leído bajo el mismo lock.
       *
       * Es distinto de `movimiento.cantidadResultante`, que es el saldo del
       * instante en que ese movimiento entró. Y la diferencia es el hallazgo:
       * ponderar el costo con el saldo previo HISTÓRICO contra el costo ACTUAL
       * mezcla dos épocas. Compra E1 de 10 a $100 que commitea el movimiento y
       * cae antes de ponderar; compra E2 de 10 a $200 que corre entera; el
       * reintento de E1 ponderaba con su saldo previo histórico (0), decidía
       * "no hay con qué promediar" y dejaba el costo en $100: las unidades de
       * E2 desaparecían del divisor. Con el saldo de AHORA (20 − 10 = 10
       * unidades ya valorizadas al costo vigente) la cuenta da $150, que es lo
       * que de verdad se pagó.
       */
      saldoActual: number;
    }
  | { estado: 'stock-no-encontrado' };

/** Qué pasó con UN producto de una toma de inventario. */
export type ResultadoConteoStock =
  | {
      estado: 'aplicado';
      stock: StockProducto;
      /** `null` cuando lo contado coincidía: no se anotó nada. */
      movimiento: MovimientoStock | null;
      /** Lo que el sistema tenía en el momento del conteo (ver `conteo-de-inventario.ts`). */
      saldoAlMomento: number;
    }
  | {
      estado: 'ya-aplicado';
      movimiento: { cantidad: number; cantidadResultante: number };
      saldoActual: number;
    }
  | { estado: 'stock-no-encontrado' };

/** Un renglón del lote atómico: qué ficha tocar, con qué referencia, y el cálculo del dominio. */
export interface MovimientoDelLote {
  productoId: UniqueEntityId;
  referenciaId: string | null;
  aplicar: (stock: StockProducto) => MovimientoStock;
  /**
   * Mueve ESA ficha aunque el producto se haya juntado en otro. Sin esto, todo
   * movimiento sobre una ficha juntada se hace en su base, convertido (ver
   * `fichas-juntadas.store.ts`). Solo lo pide el paso de las existencias al
   * juntar, que es justamente el que vacía la vieja.
   */
  sinTraducir?: boolean;
}

/** El resultado de cada renglón del lote, identificado por su producto. */
export type ResultadoMovimientoDelLote = ResultadoMovimientoStock & { productoId: string };

/**
 * Puerto de persistencia del agregado StockProducto. La implementación
 * (infrastructure) debe guardar el agregado Y sus movimientos de la sesión
 * en la misma transacción, y publicar los eventos después de persistir.
 */
export abstract class StockRepository {
  /**
   * Persiste el stock y los movimientos que traiga. NO sirve para descontar por
   * una venta: para eso está `aplicarMovimientoAtomico`, porque acá la lectura
   * ya ocurrió afuera y sin lock.
   */
  abstract guardar(stock: StockProducto): Promise<void>;

  /**
   * Sección crítica del stock: lee la ficha CON LOCK, chequea la referencia
   * ADENTRO del lock, corre `aplicar`, y escribe cantidad + movimiento +
   * outbox en UNA transacción. Mismo patrón que
   * `CuentaRepository.aplicarMovimientoAtomico` y `CafRepository.asignarFolioAtomico`.
   *
   * POR QUÉ, y por qué la lectura va adentro: el caso de uso leía el stock,
   * calculaba la cantidad nueva en memoria y recién ahí guardaba — el lock que
   * había estaba DENTRO de `guardar`, o sea después de leer. Con dos cajas
   * vendiendo el mismo producto a la vez, las dos leen 10, las dos calculan 9 y
   * las dos escriben 9: se vendieron dos unidades y el stock bajó una. Con un
   * negocio de una sola caja igual pasa, porque el poller del outbox corre cada
   * 30 s contra las mismas filas que escribe el punto de venta.
   *
   * CONTRATO DE `aplicar`: corre DENTRO de la sección crítica. Cálculo en
   * memoria y nada más — sin I/O, sin llamar a otro repositorio. Si lanza, se
   * revierte todo y la excepción sube tal cual (así `StockInsuficienteException`
   * sigue llegando al cliente).
   *
   * REGLA DE ORDEN DE ADQUISICIÓN (es lo que hace imposible el deadlock): toda
   * transacción de stock toca EXACTAMENTE UNA ficha y toma los recursos en este
   * orden:
   *   1. fila de `inventario_stocks` (FOR UPDATE)
   *   2. tupla del índice único de `inventario_movimientos`
   *   3. filas de `outbox_events`
   * El día que una transferencia entre bodegas necesite dos fichas en una
   * transacción, hay que tomarlas ordenadas por id o se cicla.
   */
  abstract aplicarMovimientoAtomico(
    productoId: UniqueEntityId,
    referenciaId: string | null,
    aplicar: (stock: StockProducto) => MovimientoStock,
  ): Promise<ResultadoMovimientoStock>;

  /**
   * La sección crítica del stock para VARIAS fichas en UNA transacción: o
   * entran todos los renglones del lote, o no entra ninguno.
   *
   * POR QUÉ EXISTE: el descuento de una receta es UN movimiento del negocio
   * repartido en N fichas (el pan, la carne, las papas del lomo). Aplicarlo
   * renglón por renglón con `aplicarMovimientoAtomico` dejaba fallos parciales:
   * si el tercer insumo reventaba, los dos primeros ya estaban commiteados y el
   * depósito quedaba mintiendo — con un insumo que redondea a 0,000 pasaba en
   * CADA plato, todos los días, no una vez cada tanto.
   *
   * ORDEN DE ADQUISICIÓN: es la excepción prevista por la regla de arriba
   * ("toda transacción toca UNA ficha"). Para no abrazarse, las fichas se toman
   * SIEMPRE ordenadas por `productoId` — dos lotes que compartan insumos piden
   * los candados en el mismo orden y el segundo espera en el primero, no se
   * ciclan. Dentro de cada renglón el orden sigue siendo ficha → tupla del
   * único → outbox.
   *
   * SEMÁNTICA POR RENGLÓN: la ficha que no existe y la referencia que ya estaba
   * NO abortan el lote — se informan en el resultado y el resto entra igual
   * (el insumo sin ficha se saltea a propósito, ver `InventarioInsumoAdapter`).
   * Lo que SÍ aborta todo es una excepción de `aplicar`: se revierte la
   * transacción completa y la excepción sube tal cual.
   */
  abstract aplicarMovimientosAtomicos(lote: MovimientoDelLote[]): Promise<ResultadoMovimientoDelLote[]>;

  /**
   * Cambia SOLO el umbral de alerta, con la ficha tomada.
   *
   * POR QUÉ NO ES `buscarPorProducto` + `guardar`: ese camino releía el saldo
   * SIN lock y lo reescribía entero — ponerle mínimo 10 a la Coca mientras la
   * caja vendía tres botellas hacía reaparecer las tres vendidas, y el kardex
   * quedaba diciendo 37 con la ficha en 40. El mínimo es metadata: el saldo
   * solo se mueve por el libro, así que acá se escribe SOLO `stock_minimo`.
   *
   * `aplicar` corre con la fila tomada y el saldo FRESCO (importa para decidir
   * si el nuevo mínimo cruza el umbral de alerta). Mismo contrato que en
   * `aplicarMovimientoAtomico`: cálculo en memoria, sin I/O.
   *
   * Devuelve la ficha ya mutada, o `null` si el producto no tiene ficha.
   */
  abstract actualizarStockMinimoAtomico(
    productoId: UniqueEntityId,
    aplicar: (stock: StockProducto) => void,
  ): Promise<StockProducto | null>;

  /**
   * LA TOMA DE INVENTARIO de UN producto, en la misma sección crítica que todo
   * movimiento (ficha con candado, referencia adentro, una transacción).
   *
   * Lo único que agrega es que, ya con la ficha tomada, lee el kardex de ESE
   * local alrededor de `momento` y calcula cuánto había cuando se contó
   * (`saldoAlMomentoDelConteo`). `aplicar` recibe la ficha y ese saldo, y
   * devuelve el movimiento de la diferencia o `null` si coincidía. Mismo
   * contrato: cálculo en memoria, sin I/O.
   */
  abstract aplicarConteoAtomico(
    productoId: UniqueEntityId,
    referenciaId: string | null,
    momento: Date,
    aplicar: (stock: StockProducto, saldoAlMomento: number) => MovimientoStock | null,
  ): Promise<ResultadoConteoStock>;

  /**
   * CUÁNTO HAY DEL PRODUCTO EN LOS DEMÁS LOCALES del negocio (todos menos el
   * activo), sumado.
   *
   * El costo del producto es UNO por negocio, así que el promedio ponderado de
   * una compra tiene que pesar contra todo lo que el negocio tiene, no solo
   * contra el local donde llegó la factura: con 100 unidades en la bodega y 0
   * en la sucursal, la compra de 10 que llegaba a la sucursal pisaba el costo
   * de las 100. Un local en negativo cuenta como cero: un faltante no es
   * mercadería valorizada con la que promediar.
   *
   * Suma también LO QUE VA EN CAMINO en un traspaso enviado y no recibido: no
   * está en ninguna ficha, pero es del negocio y se compró a su costo.
   */
  abstract saldoEnOtrosLocales(productoId: UniqueEntityId): Promise<number>;

  abstract buscarPorProducto(productoId: UniqueEntityId): Promise<StockProducto | null>;
  /**
   * Cierra la ficha: la saca del local activo, todo bajo su candado.
   *
   * `aplicar` corre con la fila tomada y el saldo FRESCO — es donde el cierre
   * anota el ajuste a cero. Antes el ajuste se calculaba AFUERA, sobre un saldo
   * leído sin lock: la venta que caía en el medio dejaba al movimiento de
   * cierre mintiendo sobre cuánto había (decía seis cuando quedaban tres), y
   * ese movimiento es el único rastro que sobrevive, porque la ficha se borra.
   *
   * NO borra el kardex. Los movimientos viven en su propia tabla y sin relación
   * de base con la ficha, justamente para que cerrarla no se lleve puesta la
   * historia de lo que pasó con esa mercadería.
   *
   * Devuelve la ficha cerrada (con sus movimientos de la sesión), o `null` si
   * no había ficha que cerrar.
   */
  abstract cerrarFichaAtomico(
    productoId: UniqueEntityId,
    aplicar: (stock: StockProducto) => void,
  ): Promise<StockProducto | null>;
  /** Todos los stocks del tenant (para el tablero de inventario). */
  abstract listar(): Promise<StockProducto[]>;
  /** Stocks con alerta activa: cantidad ≤ mínimo y mínimo > 0 (para el tablero de inventario). */
  abstract listarBajoMinimo(): Promise<StockProducto[]>;
  /**
   * Los productos que tienen ficha en ALGÚN local del tenant, sin repetir.
   *
   * Se usa al abrir un local nuevo, para abrirle ahí la ficha en 0 a todo lo
   * que el negocio ya vende. Ignora la sucursal activa a propósito: la pregunta
   * es del negocio entero, no de un local.
   */
  abstract listarProductosConFicha(): Promise<UniqueEntityId[]>;

  /**
   * LOS LOCALES DONDE EL PRODUCTO TIENE FICHA, abiertos o cerrados, ignorando
   * el local activo. Lo usa juntar dos fichas: el stock de la vieja tiene que
   * pasar en TODOS los locales donde lo hay, también en el que hoy está
   * cerrado (al reabrirlo, la lata tenía 0 y la vieja los cinco six-packs).
   */
  abstract localesConFicha(productoId: UniqueEntityId): Promise<string[]>;

  /**
   * Cuánto hay del producto en el negocio entero (todos los locales, un local
   * en negativo cuenta como cero), más lo que va en camino en un traspaso.
   * Ignora el local activo. Es el saldo contra el que se pondera un costo que
   * no entró por un local en particular (juntar dos fichas).
   */
  abstract saldoDelNegocio(productoId: UniqueEntityId): Promise<number>;
}
