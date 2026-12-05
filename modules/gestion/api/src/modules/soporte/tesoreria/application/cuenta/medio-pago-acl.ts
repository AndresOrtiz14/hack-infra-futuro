import { CodigoMedioPago } from '../../domain/value-objects/medio-pago.vo';

/**
 * Traductor de medios de pago entre bounded contexts (ACL), hermano de
 * `pesosDesde` en `money-dto.ts`.
 *
 * POR QUÉ EXISTE: `compras` tiene su PROPIO vocabulario de medios de pago
 * (`efectivo | transferencia | tarjeta | cheque`) distinto al de `tesoreria`
 * (`efectivo | transferencia | debito | credito | cheque`). Nótese `tarjeta`,
 * que en tesorería no existe.
 *
 * Sin esta traducción, pasarle el código crudo a `MedioPago.desdeCodigo()`
 * LANZA, y como los handlers relanzan el error, **ningún gasto pagado con
 * tarjeta descontaría la caja** y el outbox reintentaría el mismo evento para
 * siempre. Es exactamente el tipo de acoplamiento silencioso entre módulos que
 * un ACL previene.
 *
 * Devuelve `null` en vez de lanzar cuando el código es desconocido: un medio de
 * pago que no se puede traducir no debe frenar el movimiento de plata, solo
 * queda sin clasificar en el arqueo.
 */

const EQUIVALENCIAS: Record<string, CodigoMedioPago> = {
  efectivo: 'efectivo',
  transferencia: 'transferencia',
  debito: 'debito',
  credito: 'credito',
  cheque: 'cheque',
  // `compras` no distingue débito de crédito: su "tarjeta" entra como débito,
  // que para el arqueo da igual — lo único que importa es que NO es efectivo,
  // o sea que esa plata no está en el cajón.
  tarjeta: 'debito',
};

export function medioPagoDesde(valor: unknown): CodigoMedioPago | null {
  if (typeof valor !== 'string') return null;
  return EQUIVALENCIAS[valor.trim().toLowerCase()] ?? null;
}
