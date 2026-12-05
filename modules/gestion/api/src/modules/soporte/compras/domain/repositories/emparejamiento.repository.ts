import { UniqueEntityId } from '@shared/domain/unique-entity-id';

/** Un artículo del proveedor y el producto del catálogo con el que se emparejó. */
export interface EmparejamientoRecordado {
  /** El texto de la factura, ya normalizado. */
  textoNormalizado: string;
  productoId: string;
  /**
   * Si la última vez venía en bultos ("3 cajas") y no en unidades. Null en lo
   * aprendido antes de que esto se recordara: no se sabe, y no es lo mismo que
   * "no".
   */
  enBultos: boolean | null;
  /** En qué presentación venía la última vez (la caja de 24). Null o ausente: la de siempre. */
  presentacionId?: string | null;
}

/**
 * LO QUE EL SISTEMA YA APRENDIÓ SOBRE CÓMO FACTURA CADA PROVEEDOR.
 *
 * El proveedor escribe "QUESO GAUDA LAMINADO X 1KG" y vos le decís, una vez,
 * que eso es tu "Queso". La próxima factura de ese proveedor ya viene
 * emparejada sola.
 *
 * ES POR PROVEEDOR y no global del negocio: dos proveedores llaman distinto a
 * la misma mercadería, y peor, el mismo texto puede significar cosas distintas
 * en dos listas de precios. Aprender de uno y aplicarlo al otro emparejaría mal
 * en silencio, que es justo lo que este trabajo viene a sacar del sistema.
 */
export abstract class EmparejamientoRepository {
  /**
   * Anota que ese texto de ese proveedor es ese producto.
   *
   * PISA lo anterior si ya había algo: el comerciante cambió de opinión, o el
   * producto se desdobló. La última vez que lo emparejó a mano es la que vale.
   */
  abstract recordar(
    proveedorId: UniqueEntityId,
    textoNormalizado: string,
    productoId: UniqueEntityId,
    enBultos?: boolean,
    presentacionId?: string | null,
  ): Promise<void>;

  /** Todo lo aprendido de ese proveedor. */
  abstract listarPorProveedor(proveedorId: UniqueEntityId): Promise<EmparejamientoRecordado[]>;
}
