import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY } from '@shared/infrastructure/nest/public.decorator';
import { PERMITIDO_SIN_PLAN_KEY } from '@shared/infrastructure/nest/permitido-sin-plan.decorator';
import { PERMITIDO_PARA_VENDER_KEY } from '@shared/infrastructure/nest/permitido-para-vender.decorator';
import { CodigoEstadoTenant } from '../../../domain/value-objects/estado-tenant.vo';
import {
  NegocioEnPausaException,
  NegocioSinPlanVigenteException,
  NegocioSuspendidoException,
} from '../../../tenancy.exceptions';
import { VigenciaDelPlanCache } from '../vigencia-del-plan.cache';
import { PlanVigenteGuard } from './plan-vigente.guard';

/**
 * La decisión del guard del plan. El `Reflector` se stubea con lo que los
 * decoradores habrían dejado, y el caché con el estado del negocio.
 */
describe('PlanVigenteGuard', () => {
  const envOriginal = process.env.PLAN_EXIGIR_VIGENCIA;
  const pausaOriginal = process.env.PLAN_DIAS_HASTA_LA_PAUSA;
  const DIA = 24 * 60 * 60 * 1000;
  const AHORA = Date.parse('2026-11-20T15:00:00Z');

  afterEach(() => {
    if (envOriginal === undefined) delete process.env.PLAN_EXIGIR_VIGENCIA;
    else process.env.PLAN_EXIGIR_VIGENCIA = envOriginal;
    if (pausaOriginal === undefined) delete process.env.PLAN_DIAS_HASTA_LA_PAUSA;
    else process.env.PLAN_DIAS_HASTA_LA_PAUSA = pausaOriginal;
  });

  /** `null` es "sin sesión": un `undefined` caería al valor por defecto. */
  const contexto = (method: string, tenantId: string | null = 't-1'): ExecutionContext =>
    ({
      getType: () => 'http',
      getHandler: () => () => undefined,
      getClass: () => class {},
      switchToHttp: () => ({
        getRequest: () => ({ method, user: tenantId === null ? undefined : { tenantId } }),
      }),
    }) as unknown as ExecutionContext;

  function guard(
    estado: CodigoEstadoTenant | null,
    marcas: { publica?: boolean; permitidoSinPlan?: boolean; paraVender?: boolean } = {},
    /** Hace cuántos días venció lo pagado; `null` = no tiene `pagadoHasta` (don Claudio). */
    vencioHaceDias: number | null = null,
  ) {
    const reflector = {
      getAllAndOverride: (clave: string) =>
        clave === IS_PUBLIC_KEY
          ? marcas.publica
          : clave === PERMITIDO_SIN_PLAN_KEY
            ? marcas.permitidoSinPlan
            : clave === PERMITIDO_PARA_VENDER_KEY
              ? marcas.paraVender
              : undefined,
    } as unknown as Reflector;
    const pagadoHasta = vencioHaceDias === null ? null : new Date(AHORA - vencioHaceDias * DIA);
    const vigencia = {
      vigenciaDe: jest.fn().mockResolvedValue(estado === null ? null : { estado, pagadoHasta }),
      reloj: () => AHORA,
    };
    return {
      guard: new PlanVigenteGuard(reflector, vigencia as unknown as VigenciaDelPlanCache),
      vigencia,
    };
  }

  it('en modo consulta, escribir responde NEGOCIO_SIN_PLAN_VIGENTE', async () => {
    for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      await expect(guard('solo_lectura').guard.canActivate(contexto(metodo))).rejects.toThrow(
        NegocioSinPlanVigenteException,
      );
    }
  });

  it('suspendido, escribir responde NEGOCIO_SUSPENDIDO', async () => {
    await expect(guard('suspendido').guard.canActivate(contexto('POST'))).rejects.toThrow(
      NegocioSuspendidoException,
    );
  });

  it('mirar pasa siempre, y sin preguntar el estado', async () => {
    const { guard: g, vigencia } = guard('solo_lectura');
    for (const metodo of ['GET', 'HEAD', 'OPTIONS']) {
      await expect(g.canActivate(contexto(metodo))).resolves.toBe(true);
    }
    expect(vigencia.vigenciaDe).not.toHaveBeenCalled();
  });

  it('NF-1 · un negocio activo escribe (don Claudio), y uno en prueba también', async () => {
    await expect(guard('activo').guard.canActivate(contexto('POST'))).resolves.toBe(true);
    await expect(guard('trial').guard.canActivate(contexto('POST'))).resolves.toBe(true);
  });

  it('lo marcado @PermitidoSinPlan pasa aunque el negocio esté vencido', async () => {
    await expect(guard('solo_lectura', { permitidoSinPlan: true }).guard.canActivate(contexto('PATCH'))).resolves.toBe(
      true,
    );
  });

  it('las rutas públicas (registro, ingreso) no pasan por la regla', async () => {
    await expect(guard('solo_lectura', { publica: true }).guard.canActivate(contexto('POST'))).resolves.toBe(true);
  });

  it('sin negocio en contexto no hay a quién mirar: pasa', async () => {
    await expect(guard('solo_lectura').guard.canActivate(contexto('POST', null))).resolves.toBe(true);
  });

  it('un negocio que no está en la tabla, o que no se pudo leer, pasa: no se bloquea por un dato que falta', async () => {
    await expect(guard(null).guard.canActivate(contexto('POST'))).resolves.toBe(true);
  });

  it('O2-CA5 · PLAN_EXIGIR_VIGENCIA=false apaga la regla', async () => {
    process.env.PLAN_EXIGIR_VIGENCIA = 'false';
    await expect(guard('solo_lectura').guard.canActivate(contexto('POST'))).resolves.toBe(true);
  });

  it('cualquier otro valor la deja encendida: un tipeo no apaga el cobro', async () => {
    process.env.PLAN_EXIGIR_VIGENCIA = 'falso';
    await expect(guard('solo_lectura').guard.canActivate(contexto('POST'))).rejects.toThrow(
      NegocioSinPlanVigenteException,
    );
  });

  describe('la pausa: lo pagado vencido hace 15 días o más (02-11-2026)', () => {
    it('antes del día 15 todo sigue andando', async () => {
      await expect(guard('activo', {}, 14).guard.canActivate(contexto('POST'))).resolves.toBe(true);
    });

    it('desde el día 15, lo que no es vender responde NEGOCIO_EN_PAUSA', async () => {
      for (const metodo of ['POST', 'PUT', 'PATCH', 'DELETE']) {
        await expect(guard('activo', {}, 15).guard.canActivate(contexto(metodo))).rejects.toThrow(
          NegocioEnPausaException,
        );
      }
    });

    it('vender sigue andando en pausa: la boleta no se corta antes del día 30', async () => {
      await expect(guard('activo', { paraVender: true }, 20).guard.canActivate(contexto('POST'))).resolves.toBe(true);
    });

    it('mirar pasa en pausa, y lo marcado @PermitidoSinPlan (pagar, cerrar la caja) también', async () => {
      await expect(guard('activo', {}, 20).guard.canActivate(contexto('GET'))).resolves.toBe(true);
      await expect(guard('activo', { permitidoSinPlan: true }, 20).guard.canActivate(contexto('POST'))).resolves.toBe(
        true,
      );
    });

    it('en modo consulta, vender ya no pasa: la marca de vender no es la de sin plan', async () => {
      await expect(guard('solo_lectura', { paraVender: true }, 31).guard.canActivate(contexto('POST'))).rejects.toThrow(
        NegocioSinPlanVigenteException,
      );
    });

    it('la prueba no se pausa (vence a los 3 días), y don Claudio sin pagado hasta tampoco', async () => {
      await expect(guard('trial', {}, 20).guard.canActivate(contexto('POST'))).resolves.toBe(true);
      await expect(guard('activo', {}, null).guard.canActivate(contexto('POST'))).resolves.toBe(true);
    });

    it('PLAN_DIAS_HASTA_LA_PAUSA mueve el día', async () => {
      process.env.PLAN_DIAS_HASTA_LA_PAUSA = '20';
      await expect(guard('activo', {}, 19).guard.canActivate(contexto('POST'))).resolves.toBe(true);
      await expect(guard('activo', {}, 20).guard.canActivate(contexto('POST'))).rejects.toThrow(NegocioEnPausaException);
    });

    it('PLAN_EXIGIR_VIGENCIA=false también apaga la pausa', async () => {
      process.env.PLAN_EXIGIR_VIGENCIA = 'false';
      await expect(guard('activo', {}, 20).guard.canActivate(contexto('POST'))).resolves.toBe(true);
    });
  });
});
