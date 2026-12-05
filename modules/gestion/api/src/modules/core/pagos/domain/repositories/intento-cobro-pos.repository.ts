import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { IntentoCobroPos } from '../entities/intento-cobro-pos.entity';

/**
 * Lo que devuelve `crear`: o se insertó, o ya había uno que lo impide.
 *
 * `existente` es el mismo intento (un reintento con el mismo id) o el cobro
 * vivo o aprobado que ya tiene la venta.
 */
export type ResultadoDeCrearIntento = { creado: true } | { creado: false; existente: IntentoCobroPos };

/** Un intento de cualquier negocio, para los procesos que corren fuera de un pedido. */
export interface IntentoDeUnNegocio {
  tenantId: string;
  intentoId: string;
  sucursalId: string | null;
}

export abstract class IntentoCobroPosRepository {
  /**
   * Inserta un intento NUEVO (M0-RF1: se llama antes de hablar con la máquina).
   *
   * No inserta, y devuelve el que estorba, si ya existe uno con el mismo id o
   * si la venta ya tiene un cobro vivo o aprobado (M0-RF3). La última palabra
   * la tiene el índice único, así que dos pedidos a la vez dejan uno solo.
   */
  abstract crear(intento: IntentoCobroPos): Promise<ResultadoDeCrearIntento>;

  /**
   * Guarda los cambios de un intento leído (y encola sus eventos en la misma
   * transacción) SOLO si nadie lo cambió desde que se leyó (M0-RF4). Si otro
   * pedido llegó primero, no escribe nada y lanza
   * `IntentoCobroPosModificadoException`.
   */
  abstract guardar(intento: IntentoCobroPos): Promise<void>;

  abstract buscarPorId(id: UniqueEntityId): Promise<IntentoCobroPos | null>;

  /** Los cobros vivos de una máquina, del más nuevo al más viejo (para retomar al recargar). */
  abstract listarVivosDeLaMaquina(terminalId: UniqueEntityId): Promise<IntentoCobroPos[]>;

  /**
   * La bandeja, del más nuevo al más viejo: los aprobados cuya venta no quedó
   * hecha, y los cancelados que el cliente igual pagó cuando la venta ya tenía
   * otro cobro.
   */
  abstract listarSinVenta(): Promise<IntentoCobroPos[]>;

  /** El OTRO cobro vivo o aprobado que tiene la venta, si lo hay (el índice deja uno solo). */
  abstract otroCobroDeLaVenta(ventaId: UniqueEntityId, intentoId: UniqueEntityId): Promise<IntentoCobroPos | null>;

  /** Para el barrido: los vivos de TODOS los negocios creados desde `desde`. */
  abstract listarVivosEnTodosLosNegocios(desde: Date): Promise<IntentoDeUnNegocio[]>;

  /** Para el barrido: los aprobados con venta, resueltos hasta `hasta`, a los que nadie les revisó la venta. */
  abstract listarAprobadosPorRevisarEnTodosLosNegocios(hasta: Date): Promise<IntentoDeUnNegocio[]>;

  /**
   * Para el aviso del proveedor, que llega sin negocio: los intentos que
   * tienen esa referencia, sea del negocio que sea.
   */
  abstract buscarPorReferenciaEnTodosLosNegocios(referenciaProveedor: string): Promise<IntentoDeUnNegocio[]>;
}
