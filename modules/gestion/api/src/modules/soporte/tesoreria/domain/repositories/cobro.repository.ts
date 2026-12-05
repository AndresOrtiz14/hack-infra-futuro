import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Cobro } from '../entities/cobro.entity';

/**
 * Puerto de persistencia del agregado Cobro (con sus imputaciones). La
 * implementación guarda el cobro y sus imputaciones en la misma transacción,
 * y al guardar un cobro PAGADO recomprueba "no imputar más de lo que la venta
 * debe" adentro de esa transacción, bajo candado por venta: la foto que leyó
 * el caso de uso puede haber envejecido mientras otro cobro imputaba lo mismo.
 */
export abstract class CobroRepository {
  abstract guardar(cobro: Cobro): Promise<void>;

  /**
   * Guarda el cobro reclamando su clave de idempotencia. Si la clave ya la
   * tiene otro cobro del negocio, NO escribe nada y devuelve el que ya estaba:
   * dos llamadas con la misma clave son EL MISMO cobro, aunque entren en
   * paralelo (la regla la hace verdadera un índice único parcial en la base,
   * no una lectura previa).
   */
  abstract guardarNuevoConClave(cobro: Cobro, claveIdempotencia: string): Promise<Cobro>;

  /** El cobro que ya reclamó esta clave en el negocio, si existe. */
  abstract buscarPorClave(claveIdempotencia: string): Promise<Cobro | null>;
  abstract buscarPorId(id: UniqueEntityId): Promise<Cobro | null>;
  abstract listarPorCliente(clienteId: UniqueEntityId): Promise<Cobro[]>;
  /** Todos los cobros del tenant (para reportes/dashboard). */
  abstract listar(): Promise<Cobro[]>;
}
