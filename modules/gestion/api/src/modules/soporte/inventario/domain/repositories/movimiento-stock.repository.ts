import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { MovimientoStock } from '../entities/movimiento-stock.entity';

/**
 * Puerto de lectura/escritura del historial de movimientos (trazabilidad).
 * El historial completo vive acá; el agregado solo retiene los movimientos
 * generados en la sesión.
 */
export abstract class MovimientoStockRepository {
  abstract guardar(movimiento: MovimientoStock): Promise<void>;
  /**
   * Historial de un producto, del más reciente al más antiguo. Con `pagina`,
   * solo ese tramo: `cuantos` desde el lugar `desde` (0 es el más reciente).
   * Sin ella, entero: lo usan los cálculos que necesitan todo el kardex.
   */
  abstract listarPorProducto(
    productoId: UniqueEntityId,
    pagina?: { desde: number; cuantos: number },
  ): Promise<MovimientoStock[]>;
  /**
   * true si ya existe un movimiento con esa `referenciaId` (cualquier
   * producto). Base de la idempotencia de los handlers de eventos: antes de
   * aplicar un movimiento originado por un evento (compra, venta, remito) se
   * consulta esto para no duplicar stock si el bus reentrega el mismo evento.
   */
  abstract existeConReferencia(referenciaId: string): Promise<boolean>;
  /**
   * Los movimientos de esas referencias, de una.
   *
   * Es la base del acuse de recibo de una compra: en vez de guardar en otra
   * tabla qué entró —que podría desviarse de la verdad—, se le pregunta al
   * kardex, que ES la verdad. Las referencias que no existen simplemente no
   * vienen, y eso mismo es la respuesta: esa línea no entró.
   */
  abstract listarPorReferencias(referenciaIds: string[]): Promise<MovimientoStock[]>;
  /**
   * EN QUÉ LOCAL quedó anotado ese movimiento, o `null` si no existe (o si la
   * implementación no maneja locales, como la de memoria).
   *
   * El local no es parte del movimiento como objeto de dominio: es dónde está
   * guardado. Pero deshacer un movimiento tiene que ocurrir EN EL MISMO LOCAL
   * donde ocurrió el original, y quien deshace (el handler de una anulación)
   * corre en el local de quien anuló, que puede ser otro. Sin esto, anular
   * desde el local de al lado sacaba la mercadería del local equivocado y
   * dejaba la fantasma donde estaba.
   */
  abstract localDeLaReferencia(referenciaId: string): Promise<string | null>;
  /**
   * LOS MOVIMIENTOS CUYA REFERENCIA EMPIEZA ASÍ, cada uno con el local donde
   * quedó (`null` si la implementación no maneja locales). En cualquier local.
   *
   * Es para deshacer una venta: lo que salió con ella son las referencias
   * `venta:{id}:{línea}` y, si llevaba recetas, `venta:{id}:{línea}:receta:{insumo}`.
   * El evento de la anulación no trae las líneas; el kardex sí, y es la verdad
   * de lo que de verdad salió y de dónde.
   */
  abstract conLocalPorPrefijo(prefijo: string): Promise<Array<{ movimiento: MovimientoStock; local: string | null }>>;
}
