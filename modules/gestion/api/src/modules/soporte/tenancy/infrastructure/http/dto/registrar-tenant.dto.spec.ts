import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { excepcionDeValidacionEnEspanol } from '@shared/infrastructure/nest/validacion-en-espanol';
import { Plan } from '../../../domain/value-objects/plan.vo';
import { MENSAJE_PLAN_NO_SE_OFRECE } from '../../../tenancy.exceptions';
import { RegistrarTenantDto } from './registrar-tenant.dto';

/**
 * AL REGISTRARSE SE ELIGE INICIO O PYME (Pro dejó de ofrecerse el 15-09-2026).
 *
 * Lo que se prueba es la puerta de entrada: el alta rechaza Pro con un mensaje
 * que dice qué elegir. El dominio no cambia, porque hay negocios que ya están
 * en Pro y tienen que seguir funcionando.
 */
describe('RegistrarTenantDto · el plan', () => {
  const base = { nombre: 'El Trago', subdominio: 'eltrago', rubro: 'botilleria' };

  /** Lo que le llega a la pantalla, pasado por el mismo traductor que usa la API. */
  async function respuestaCon(plan: unknown): Promise<{ status: number; message: unknown } | null> {
    const errores = await validate(plainToInstance(RegistrarTenantDto, { ...base, plan }));
    if (errores.length === 0) return null;
    const excepcion = excepcionDeValidacionEnEspanol(errores);
    return { status: excepcion.getStatus(), message: (excepcion.getResponse() as { message: unknown }).message };
  }

  it('PRO YA NO SE OFRECE: 400 con un mensaje que dice qué elegir', async () => {
    expect(await respuestaCon('pro')).toEqual({
      status: 400,
      message: MENSAJE_PLAN_NO_SE_OFRECE,
    });
    // Escrito a mano por alguien, con mayúsculas o espacios, es el mismo pedido.
    expect((await respuestaCon(' PRO '))?.message).toBe(MENSAJE_PLAN_NO_SE_OFRECE);
  });

  it('se elige el plan único, y Pyme se sigue recibiendo de un front de antes', async () => {
    expect(await respuestaCon('inicio')).toBeNull();
    expect(await respuestaCon('pyme')).toBeNull();
  });

  it('sin plan, el alta sigue como siempre', async () => {
    expect(await respuestaCon(undefined)).toBeNull();
  });

  it('un plan que no existe también dice qué elegir', async () => {
    expect(await respuestaCon('gratis')).toEqual({ status: 400, message: MENSAJE_PLAN_NO_SE_OFRECE });
  });

  it('el dominio sigue conociendo Pro, para los negocios que ya están en ese plan', () => {
    expect(Plan.desdeCodigo('pro').equals(Plan.PRO)).toBe(true);
  });
});

describe('RegistrarTenantDto · el nombre del negocio', () => {
  const base = { subdominio: 'eltrago', rubro: 'botilleria' };
  const errores = (nombre: string) => validate(plainToInstance(RegistrarTenantDto, { ...base, nombre }));

  it('hasta 120 caracteres entra', async () => {
    expect(await errores('a'.repeat(120))).toHaveLength(0);
  });

  it('más largo responde 400 con el motivo, en vez de llegar a la base y volver como error interno', async () => {
    const [error] = await errores('a'.repeat(700));
    expect(error.property).toBe('nombre');
    const excepcion = excepcionDeValidacionEnEspanol([error]);
    expect(excepcion.getStatus()).toBe(400);
    expect(JSON.stringify(excepcion.getResponse())).toContain('hasta 120 caracteres');
  });
});
