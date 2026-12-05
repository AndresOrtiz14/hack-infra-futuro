import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { MENSAJE_PLAN_NO_SE_OFRECE } from '../../../tenancy.exceptions';
import { ActivarPlanTenantDto } from './activar-plan-tenant.dto';
import { CambiarPlanDePruebaDto } from './cambiar-plan-de-prueba.dto';
import { CambiarPlanDelNegocioDto, RegistrarPagoAManoDto } from './plataforma.dto';
import { RegistrarTenantDto } from './registrar-tenant.dto';

/**
 * TODO LO QUE DEJA ELEGIR UN PLAN ACEPTA SOLO LOS QUE SE VENDEN.
 *
 * Desde el 08-11-2026 hay uno solo. Se prueba cada pedido que trae un plan:
 * registrarse, probar otro, activarlo, pagarlo a mano y cambiarlo desde la
 * consola. Con Pro, todos dicen lo mismo; con Pyme, que todavía llega de un front de antes, ninguno se queja del plan.
 */
describe('los pedidos que eligen un plan', () => {
  const pedidos: Array<[string, new () => object, Record<string, unknown>]> = [
    ['registrarse', RegistrarTenantDto, { nombre: 'El Trago', subdominio: 'eltrago', rubro: 'botilleria' }],
    ['probar otro plan', CambiarPlanDePruebaDto, {}],
    ['activar un plan', ActivarPlanTenantDto, {}],
    ['pagar a mano', RegistrarPagoAManoDto, { meses: 1, monto: 39990, medio: 'transferencia' }],
    ['cambiar el plan desde la consola', CambiarPlanDelNegocioDto, {}],
  ];

  async function erroresDelPlan(Dto: new () => object, resto: Record<string, unknown>, plan: string) {
    const errores = await validate(plainToInstance(Dto, { ...resto, plan }));
    return errores.filter((error) => error.property === 'plan').flatMap((error) => Object.values(error.constraints ?? {}));
  }

  it.each(pedidos)('%s: Pro se rechaza con el mensaje de siempre', async (_nombre, Dto, resto) => {
    expect(await erroresDelPlan(Dto, resto, 'pro')).toEqual([MENSAJE_PLAN_NO_SE_OFRECE]);
  });

  it.each(pedidos)('%s: el plan único pasa, y Pyme se sigue recibiendo', async (_nombre, Dto, resto) => {
    expect(await erroresDelPlan(Dto, resto, 'inicio')).toEqual([]);
    expect(await erroresDelPlan(Dto, resto, 'pyme')).toEqual([]);
  });
});
