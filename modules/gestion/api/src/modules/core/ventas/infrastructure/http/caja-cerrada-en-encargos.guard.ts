import { applyDecorators, CanActivate, ExecutionContext, Injectable, SetMetadata, UseGuards } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { TurnoDeCajaPort } from '../../application/ports/turno-de-caja.port';
import { laCajaFrenaLaVenta } from '../../application/comprobante/caja-cerrada-al-vender';
import { CajaCerradaAlVenderException } from '../../ventas.exceptions';

const ENTRA_DINERO = 'encargos.entra-dinero';

/** El cuerpo tal como llega, antes del ValidationPipe: el guard corre antes. */
type Cuerpo = Record<string, unknown>;

/**
 * TOMAR, ABONAR O ENTREGAR UN ENCARGO CON LA CAJA CERRADA SE PREGUNTA, COMO EN
 * VENDER (hallazgo H6 del 03-12-2026).
 *
 * Con el turno cerrado, Vender responde 409 `CAJA_CERRADA_AL_VENDER` y el
 * encargo no: la seña, el abono o el saldo entraban fuera de todo cuadre. Ahora
 * los tres responden lo mismo que Vender, con las mismas salidas:
 *  - `conCajaCerrada: true` en el cuerpo: quien cobra confirmó, y pasa;
 *  - el local que nunca abrió turno no usa el cuadre, y pasa como siempre;
 *  - si en ese pedido no entra dinero (`entraDinero` dice que no), pasa.
 *
 * Va antes del caso de uso, y por eso antes de emitir: cortar el cobro después
 * dejaría la boleta emitida con el dinero en la mano.
 */
export const PreguntaPorLaCajaCerrada = (entraDinero: (cuerpo: Cuerpo) => boolean) =>
  applyDecorators(SetMetadata(ENTRA_DINERO, entraDinero), UseGuards(CajaCerradaEnEncargosGuard));

@Injectable()
export class CajaCerradaEnEncargosGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly turnoDeCaja: TurnoDeCajaPort,
  ) {}

  async canActivate(contexto: ExecutionContext): Promise<boolean> {
    const entraDinero = this.reflector.get<((cuerpo: Cuerpo) => boolean) | undefined>(ENTRA_DINERO, contexto.getHandler());
    const cuerpo = (contexto.switchToHttp().getRequest<{ body?: unknown }>().body ?? {}) as Cuerpo;
    if (cuerpo.conCajaCerrada === true) return true;
    if (entraDinero !== undefined && !entraDinero(cuerpo)) return true;
    if (laCajaFrenaLaVenta(await this.turnoDeCaja.estadoEnElLocal())) {
      throw new CajaCerradaAlVenderException();
    }
    return true;
  }
}
