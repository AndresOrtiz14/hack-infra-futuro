import { Suscripcion } from '../entities/suscripcion.entity';
import { ProveedorDeCobro } from '../value-objects/plan-contratado';

/**
 * Puerto de persistencia de la suscripción con tarjeta (una por negocio).
 *
 * Dos de sus búsquedas CRUZAN NEGOCIOS a propósito, y lo dicen en el nombre:
 * lo que llega de la pasarela (la vuelta del navegador, el aviso de un pago, la
 * sincronización diaria) no trae sesión, así que no hay negocio activo del que
 * partir. Todo lo demás filtra por el negocio del contexto, como el resto del
 * sistema.
 */
export abstract class SuscripcionRepository {
  /** Guarda en el negocio de la suscripción (no en el del contexto). */
  abstract guardar(suscripcion: Suscripcion): Promise<void>;

  /** La del negocio activo, o `null` si nunca pidió pagar con tarjeta. */
  abstract buscarDelNegocioActual(): Promise<Suscripcion | null>;

  /** CRUZA NEGOCIOS: la vuelta de la inscripción trae el id y nada más. */
  abstract buscarPorIdEntreTodosLosNegocios(id: string): Promise<Suscripcion | null>;

  /**
   * CRUZA NEGOCIOS: las que la pasarela puede estar cobrando. Las activas, las
   * con problemas, y las canceladas desde `canceladasDesde` (una cancelada al
   * final del período todavía puede recibir el pago de un reintento).
   */
  abstract listarCobrablesEntreTodosLosNegocios(
    proveedor: ProveedorDeCobro,
    canceladasDesde: Date,
  ): Promise<Suscripcion[]>;

  /**
   * CRUZA NEGOCIOS: las que tienen una inscripción de tarjeta sin resolver,
   * pedida entre esas dos fechas. Las revisa `CompletarInscripcionesEnCursoUseCase`.
   */
  abstract listarConInscripcionEnCursoEntreTodosLosNegocios(
    proveedor: ProveedorDeCobro,
    pedidasDesde: Date,
    pedidasHasta: Date,
  ): Promise<Suscripcion[]>;
}
