import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import type { DataSource } from 'typeorm';
import { PlataformaGuard, usuariosDePlataforma } from './plataforma.guard';
import { PlataformaController } from '../../http/plataforma.controller';
import { TenantController } from '../../http/tenant.controller';
import { CertificacionesPlataformaController } from '@modules/fiscal/infrastructure/http/certificaciones-plataforma.controller';

const DANILO = '0190a1b2-c3d4-4e5f-8a6b-7c8d9e0f1a2b';
const MOISES = '0190a1b2-c3d4-4e5f-8a6b-7c8d9e0f1a2c';
const SU_NEGOCIO = '0190a1b2-c3d4-4e5f-8a6b-000000000001';

describe('PlataformaGuard', () => {
  const envOriginal = process.env.PLATAFORMA_USUARIOS;

  afterEach(() => {
    if (envOriginal === undefined) delete process.env.PLATAFORMA_USUARIOS;
    else process.env.PLATAFORMA_USUARIOS = envOriginal;
  });

  /** La base contesta que es dueño solo para los de `duenos`. */
  const guardia = (duenos: string[] = [DANILO, MOISES]) => {
    const query = jest.fn((_sql: string, [id]: string[]) => Promise.resolve(duenos.includes(id) ? [{ '?column?': 1 }] : []));
    return { guard: new PlataformaGuard({ query } as unknown as DataSource), query };
  };

  const contexto = (usuarioId?: string, tenantId: string = SU_NEGOCIO): ExecutionContext =>
    ({
      switchToHttp: () => ({ getRequest: () => ({ user: usuarioId ? { usuarioId, tenantId, esAdmin: true } : undefined }) }),
    }) as unknown as ExecutionContext;

  it('deja pasar a un usuario de la lista que es el dueño de su negocio', async () => {
    process.env.PLATAFORMA_USUARIOS = `${DANILO}, ${MOISES}`;
    const { guard, query } = guardia();
    await expect(guard.canActivate(contexto(MOISES))).resolves.toBe(true);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('es_dueno'), [MOISES, SU_NEGOCIO]);
  });

  // #161 de la lista del 29-11: la consola colgaba de un usuario común, que
  // otro administrador de su negocio podía tomar cambiándole la clave.
  it('el de la lista que no es el dueño de su negocio no entra: 403', async () => {
    process.env.PLATAFORMA_USUARIOS = DANILO;
    const { guard } = guardia([]);
    await expect(guard.canActivate(contexto(DANILO))).rejects.toThrow(ForbiddenException);
  });

  it('O4-CA1 · el admin de un negocio no es plataforma, aunque sea dueño: 403 sin preguntar a la base', async () => {
    process.env.PLATAFORMA_USUARIOS = DANILO;
    const { guard, query } = guardia([MOISES]);
    await expect(guard.canActivate(contexto(MOISES))).rejects.toThrow(ForbiddenException);
    expect(query).not.toHaveBeenCalled();
  });

  it('sin la variable no entra nadie', async () => {
    delete process.env.PLATAFORMA_USUARIOS;
    await expect(guardia().guard.canActivate(contexto(DANILO))).rejects.toThrow(ForbiddenException);
  });

  it('sin sesión tampoco', async () => {
    process.env.PLATAFORMA_USUARIOS = DANILO;
    await expect(guardia().guard.canActivate(contexto())).rejects.toThrow(ForbiddenException);
  });

  it('un id que no es de verdad no llega a la base', async () => {
    process.env.PLATAFORMA_USUARIOS = 'u-danilo';
    const { guard, query } = guardia();
    await expect(guard.canActivate(contexto('u-danilo'))).rejects.toThrow(ForbiddenException);
    expect(query).not.toHaveBeenCalled();
  });

  it('la lista ignora espacios y comas de más: un id vacío no deja pasar a quien no tiene id', () => {
    process.env.PLATAFORMA_USUARIOS = ' , u-danilo ,, ';
    expect([...usuariosDePlataforma()]).toEqual(['u-danilo']);
  });
});

/**
 * TODA LA CONSOLA DETRÁS DEL GUARDIA (#161). Lo que cruza negocios vive en tres
 * controllers; si mañana alguien suma una ruta sin el guardia, esto lo dice.
 */
describe('las rutas de la plataforma', () => {
  const guardiasDe = (objetivo: object): unknown[] => (Reflect.getMetadata(GUARDS_METADATA, objetivo) as unknown[]) ?? [];

  it.each([
    ['PlataformaController', PlataformaController],
    ['CertificacionesPlataformaController', CertificacionesPlataformaController],
  ])('%s entero va con PlataformaGuard', (_nombre, controller) => {
    expect(guardiasDe(controller)).toContain(PlataformaGuard);
  });

  it.each(['vencer', 'activarPlanTenant', 'suspenderTenant'] as const)(
    'TenantController.%s va con PlataformaGuard',
    (metodo) => {
      const ruta = Object.getOwnPropertyDescriptor(TenantController.prototype, metodo)?.value as object;
      expect(guardiasDe(ruta)).toContain(PlataformaGuard);
    },
  );
});
