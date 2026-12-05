import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ComprobanteController } from '@modules/ventas/infrastructure/http/comprobante-venta.controller';
import { NegocioSinPlanVigenteException, NegocioSuspendidoException } from '../../../tenancy.exceptions';
import { VigenciaDelPlanCache } from '../vigencia-del-plan.cache';
import { PlanVigenteGuard } from './plan-vigente.guard';

/**
 * LA BOLETA QUE YA SALIÓ IMPRESA SUBE AUNQUE EL PLAN HAYA VENCIDO (28-11-2026).
 *
 * La caja instalada vendió sin internet e imprimió la boleta con su folio. Si
 * mientras tanto el negocio pasó a modo consulta o lo suspendieron, la subida
 * respondía 402 y esa boleta, que el cliente ya se llevó, nunca llegaba al
 * SII. Se prueba con el `Reflector` de verdad sobre el controller de verdad:
 * si alguien saca la marca de la ruta, esto falla.
 */
describe('PlanVigenteGuard · la venta de la caja instalada que ya imprimió su boleta', () => {
  const guardCon = (estado: 'solo_lectura' | 'suspendido') =>
    new PlanVigenteGuard(new Reflector(), {
      vigenciaDe: () => Promise.resolve({ estado, pagadoHasta: null }),
      reloj: () => Date.now(),
    } as unknown as VigenciaDelPlanCache);

  const prototipo = ComprobanteController.prototype as unknown as Record<string, () => unknown>;
  const subir = (body: unknown, handler = prototipo.registrarVentaDeLaCaja): ExecutionContext =>
    ({
      getType: () => 'http',
      getHandler: () => handler,
      getClass: () => ComprobanteController,
      switchToHttp: () => ({ getRequest: () => ({ method: 'POST', user: { tenantId: 't-1' }, body }) }),
    }) as unknown as ExecutionContext;

  const conFolio = { claveIdempotencia: 'caja-1', folio: 1203, dispositivoId: '9f1c2b3a-0000-4000-8000-000000000001' };

  it('en modo consulta, la que trae el folio impreso pasa el candado', async () => {
    await expect(guardCon('solo_lectura').canActivate(subir(conFolio))).resolves.toBe(true);
  });

  it('suspendido, también', async () => {
    await expect(guardCon('suspendido').canActivate(subir(conFolio))).resolves.toBe(true);
  });

  it('sin folio propio es un documento nuevo: el modo consulta no la deja pasar', async () => {
    await expect(guardCon('solo_lectura').canActivate(subir({ claveIdempotencia: 'caja-1' }))).rejects.toThrow(
      NegocioSinPlanVigenteException,
    );
    await expect(guardCon('suspendido').canActivate(subir({ claveIdempotencia: 'caja-1' }))).rejects.toThrow(
      NegocioSuspendidoException,
    );
  });

  it('el folio sin la caja que lo imprimió, o uno que no es número, no alcanza', async () => {
    const guard = guardCon('solo_lectura');
    await expect(guard.canActivate(subir({ folio: 1203 }))).rejects.toThrow(NegocioSinPlanVigenteException);
    await expect(guard.canActivate(subir({ ...conFolio, folio: '1203' }))).rejects.toThrow(NegocioSinPlanVigenteException);
    await expect(guard.canActivate(subir({ ...conFolio, folio: 0 }))).rejects.toThrow(NegocioSinPlanVigenteException);
  });

  it('la marca es de esa ruta: abrir un borrador con un folio en el cuerpo sigue cerrado', async () => {
    await expect(guardCon('solo_lectura').canActivate(subir(conFolio, prototipo.crearBorrador))).rejects.toThrow(
      NegocioSinPlanVigenteException,
    );
  });
});
