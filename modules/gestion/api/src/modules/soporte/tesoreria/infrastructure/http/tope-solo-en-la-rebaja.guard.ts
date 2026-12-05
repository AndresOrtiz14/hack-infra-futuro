import { ExecutionContext, Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * EL TOPE POR IP DE LA CLAVE, SOLO CUANDO SE PIDE LA CLAVE.
 *
 * `POST /cuentas-corrientes/:id/pagos` es dos cosas: cobrar la libreta (entra
 * plata a una caja, sin clave) y rebajar la deuda sin plata (pide la clave de
 * un administrador). La rebaja no tenía tope por IP, así que desde un mismo
 * lugar se podían probar claves sin freno más que el de cinco por usuario. Un
 * tope en toda la ruta frenaría también al mostrador que cobra fiado seguido;
 * por eso solo cuenta el pago que pide la clave (`pagoDeFiadoPideClave`).
 */
@Injectable()
export class TopeSoloEnLaRebajaGuard extends ThrottlerGuard {
  protected override async shouldSkip(context: ExecutionContext): Promise<boolean> {
    const body = context.switchToHttp().getRequest<{ body?: Record<string, unknown> }>().body ?? {};
    return !pagoDeFiadoPideClave(body) || (await super.shouldSkip(context));
  }
}

/**
 * Los medios que alguien coteja después: el efectivo, al contar el cajón; la
 * tarjeta, contra el depósito de la máquina en el banco.
 */
const MEDIOS_QUE_SE_COTEJAN = ['efectivo', 'debito', 'credito'];

/**
 * ¿ESTE PAGO DE FIADO PIDE LA CLAVE DE UN ADMINISTRADOR? (12-11-2026, S18)
 *
 * Sí cuando nadie va a cotejar que la plata llegó:
 * - la rebaja, que no mete plata a ninguna caja;
 * - el pago por transferencia o cheque: baja la deuda y sube el banco, y nadie
 *   mira si la transferencia existe. El vecino pagaba $20.000 en efectivo, el
 *   cajero lo anotaba "por transferencia" y se quedaba los billetes: el cajón
 *   cuadraba y el banco mostraba plata que nunca llegó;
 * - la cuenta elegida a mano (`cuentaId`): es la misma puerta, mandando el
 *   efectivo al banco. La pantalla nunca la manda; la cuenta la resuelve el
 *   servidor por el medio.
 */
export function pagoDeFiadoPideClave(body: Record<string, unknown>): boolean {
  if (esRebajaDeFiado(body)) return true;
  const cuentaAMano = typeof body.cuentaId === 'string' && body.cuentaId.trim().length > 0;
  const medio = typeof body.medioPago === 'string' ? body.medioPago.trim() : '';
  return cuentaAMano || !MEDIOS_QUE_SE_COTEJAN.includes(medio);
}

/** El pago que NO mete plata a ninguna caja: baja la deuda sin que entre nada (y pide la clave). */
export function esRebajaDeFiado(body: Record<string, unknown>): boolean {
  const lleno = (v: unknown) => typeof v === 'string' && v.trim().length > 0;
  return !lleno(body.medioPago) && !lleno(body.cuentaId);
}
