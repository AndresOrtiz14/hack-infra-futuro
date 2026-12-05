import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Tenant } from '../entities/tenant.entity';
import { PagoDelPlan } from '../entities/pago-del-plan.entity';

/** Qué pasó al intentar registrar un pago. */
export type ResultadoRegistroDePago =
  /** El pago es nuevo: quedó anotado y el negocio quedó con el pago aplicado. */
  | { estado: 'registrado'; pago: PagoDelPlan; tenant: Tenant }
  /** Ese (proveedor, referencia) ya estaba: no se escribió nada. No es un error. */
  | { estado: 'ya-estaba'; pago: PagoDelPlan; tenant: Tenant | null }
  | { estado: 'negocio-no-encontrado' };

/**
 * Los pagos del plan.
 *
 * El registro es ATÓMICO a propósito, y por eso no es un `guardar` suelto:
 * anotar el pago y correr el `pagadoHasta` del negocio van en la MISMA
 * transacción y con la fila del negocio tomada. Así:
 *  - el mismo pago avisado dos veces a la vez (el webhook y la sincronización
 *    diaria, o dos réplicas) corre el mes una sola vez: el segundo espera, ve
 *    el pago y sale con `ya-estaba` (O3-RN1);
 *  - dos pagos distintos del mismo negocio no se pisan el `pagadoHasta`;
 *  - si algo revienta a la mitad, no queda un pago anotado sin aplicar ni un
 *    negocio activado sin su pago.
 */
export abstract class PagoDelPlanRepository {
  /**
   * Toma la fila del negocio, mira si (proveedor, referencia) ya estaba y, si
   * no, llama a `aplicar` con el negocio: `aplicar` le aplica el pago (regla
   * del dominio, sin I/O) y devuelve el `PagoDelPlan` a anotar. Guarda los dos
   * juntos.
   */
  abstract registrarAtomico(
    tenantId: UniqueEntityId,
    proveedor: string,
    referenciaExterna: string,
    aplicar: (tenant: Tenant) => PagoDelPlan,
  ): Promise<ResultadoRegistroDePago>;

  /**
   * Anota un cargo que NO paga el plan (los adicionales): no toma ni escribe la
   * fila del negocio. (proveedor, referencia) repetido contesta `ya_estaba`.
   */
  abstract anotarSinTocarElNegocio(pago: PagoDelPlan): Promise<'registrado' | 'ya_estaba'>;

  /** Los pagos de un negocio, del más nuevo al más viejo. */
  abstract listarDelNegocio(tenantId: UniqueEntityId): Promise<PagoDelPlan[]>;
}
