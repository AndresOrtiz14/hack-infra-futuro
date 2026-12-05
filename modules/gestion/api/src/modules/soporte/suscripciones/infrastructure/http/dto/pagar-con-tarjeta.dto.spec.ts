import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PLANES_EN_VENTA } from '@modules/tenancy/application/plan/precios-por-plan';
import { MENSAJE_PLAN_NO_SE_OFRECE as MENSAJE_DE_TENANCY } from '@modules/tenancy/tenancy.exceptions';
import { PLANES_CONTRATABLES } from '../../../domain/value-objects/plan-contratado';
import { MENSAJE_PLAN_NO_SE_OFRECE } from '../../../suscripciones.exceptions';
import { PagarConTarjetaDto } from './pagar-con-tarjeta.dto';

/**
 * PAGAR CON TARJETA ACEPTA SOLO LOS PLANES QUE SE VENDEN.
 *
 * Desde el 08-11-2026 hay uno solo. El cobro tiene su propia lista (su
 * dominio no puede importar a tenancy), así que acá se ata a la de tenancy: si
 * un día se vuelve a vender un plan, o se retira otro, este test avisa antes de
 * que alguien pague lo que no se vende o no pueda pagar lo que sí.
 */
describe('pagar con tarjeta: solo los planes que se venden', () => {
  it('los planes que se pagan son los que tenancy vende, y el mensaje es el mismo', () => {
    expect([...PLANES_CONTRATABLES]).toEqual([...PLANES_EN_VENTA]);
    expect(MENSAJE_PLAN_NO_SE_OFRECE).toBe(MENSAJE_DE_TENANCY);
  });

  async function erroresDelPlan(plan: unknown): Promise<string[]> {
    const errores = await validate(plainToInstance(PagarConTarjetaDto, { plan }));
    return errores.filter((error) => error.property === 'plan').flatMap((error) => Object.values(error.constraints ?? {}));
  }

  it('Pro se rechaza con el mensaje de siempre', async () => {
    expect(await erroresDelPlan('pro')).toEqual(['Ese plan ya no se ofrece: elige el plan HiGestio']);
  });

  it('el plan único pasa, y Pyme se sigue recibiendo de un front de antes', async () => {
    expect(await erroresDelPlan('inicio')).toEqual([]);
    expect(await erroresDelPlan('pyme')).toEqual([]);
  });
});

describe('pagar con tarjeta: por mes o por año', () => {
  async function errores(cuerpo: Record<string, unknown>): Promise<string[]> {
    const encontrados = await validate(plainToInstance(PagarConTarjetaDto, cuerpo));
    return encontrados.flatMap((error) => Object.values(error.constraints ?? {}));
  }

  it('sin decir nada sigue valiendo, como pedía el front de antes: es mensual', async () => {
    expect(await errores({ plan: 'inicio' })).toEqual([]);
  });

  it('mensual y anual se aceptan', async () => {
    expect(await errores({ plan: 'inicio', periodicidad: 'mensual' })).toEqual([]);
    expect(await errores({ plan: 'inicio', periodicidad: 'anual' })).toEqual([]);
  });

  it('cualquier otra cosa se rechaza', async () => {
    expect(await errores({ plan: 'inicio', periodicidad: 'semestral' })).toEqual(['Se paga mensual o anual']);
  });
});
