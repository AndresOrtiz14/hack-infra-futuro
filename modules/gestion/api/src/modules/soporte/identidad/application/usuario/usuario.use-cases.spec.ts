import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryUsuarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-usuario.repository';
import {
  LimiteDeUsuariosAlcanzadoException,
  LimiteDeUsuariosPorLocalAlcanzadoException,
  UltimoAdminException,
  UsernameDuplicadoException,
  UsuarioNoEncontradoException,
  UsuarioYaEsAdminException,
} from '../../identidad.exceptions';
import { RegistrarUsuarioUseCase } from './registrar-usuario.use-case';
import { ListarUsuariosUseCase } from './listar-usuarios.use-case';
import { DesactivarUsuarioUseCase } from './desactivar-usuario.use-case';
import { PromoverAdminUseCase } from './promover-admin.use-case';
import { DegradarAdminUseCase } from './degradar-admin.use-case';
import { OtorgarModulosUseCase } from './otorgar-modulos.use-case';
import { RevocarModulosUseCase } from './revocar-modulos.use-case';
import { VerificarAccesoUseCase } from './verificar-acceso.use-case';
import { ActivarUsuarioUseCase } from './activar-usuario.use-case';
import { CorregirUsuarioUseCase } from './corregir-usuario.use-case';
import { PlanDelNegocioPort } from '../ports/plan-del-negocio.port';

/** Doble del plan contratado: solo importa el tope y cómo se llama. */
const planCon = (tope: number, plan = 'HiGestio'): PlanDelNegocioPort => ({
  topeDeUsuarios: async () => ({ tope, porLocal: Infinity, plan }),
});

describe('Usuario · casos de uso', () => {
  let repo: InMemoryUsuarioRepository;
  let publisher: InMemoryEventPublisher;

  beforeEach(() => {
    repo = new InMemoryUsuarioRepository();
    publisher = new InMemoryEventPublisher();
  });

  const registrar = (over: Partial<Parameters<RegistrarUsuarioUseCase['execute']>[0]> = {}) =>
    new RegistrarUsuarioUseCase(repo, publisher).execute({
      username: 'juan.perez',
      passwordHash: 'hash-abc',
      ...over,
    });

  /**
   * El tope de personas es política COMERCIAL, no una regla del negocio del
   * comerciante: por eso vive en el caso de uso y no en el dominio, igual que
   * el tope de locales.
   */
  // Auditoría 19-10: desactivar a uno, crear a otro en su puesto y reactivar al
  // primero dejaba al negocio con más personas de las que trae su plan.
  describe('ActivarUsuario · tope del plan', () => {
    it('reactivar a alguien ocupa un puesto: con el plan lleno, no se puede', async () => {
      const { id } = await new RegistrarUsuarioUseCase(repo, publisher, planCon(2)).execute({ username: 'juan.perez', passwordHash: 'h' });
      await new RegistrarUsuarioUseCase(repo, publisher, planCon(2)).execute({ username: 'ana.soto', passwordHash: 'h' });
      await new DesactivarUsuarioUseCase(repo, publisher).execute({ id });
      await new RegistrarUsuarioUseCase(repo, publisher, planCon(2)).execute({ username: 'luis.rojas', passwordHash: 'h' });

      await expect(new ActivarUsuarioUseCase(repo, publisher, undefined, planCon(2)).execute({ id })).rejects.toThrow(
        LimiteDeUsuariosAlcanzadoException,
      );
      // Con lugar, sí.
      await expect(new ActivarUsuarioUseCase(repo, publisher, undefined, planCon(3)).execute({ id })).resolves.toBeUndefined();
    });
  });

  describe('ya no hay tope por local (08-11-2026)', () => {
    const NORTE = '22222222-2222-4222-8222-222222222222';
    const registrar = (username: string) =>
      new RegistrarUsuarioUseCase(repo, publisher, planCon(3)).execute({ username, passwordHash: 'h', sucursalId: NORTE });

    it('todas las personas del negocio pueden trabajar en el mismo local', async () => {
      await registrar('ana.soto');
      await registrar('luis.rojas');

      await expect(registrar('juan.perez')).resolves.toBeDefined();
      await expect(registrar('rosa.diaz')).rejects.toThrow(LimiteDeUsuariosAlcanzadoException);
    });
  });

  describe('RegistrarUsuario · tope del plan', () => {
    const registrarConPlan = (plan: PlanDelNegocioPort, username: string) =>
      new RegistrarUsuarioUseCase(repo, publisher, plan).execute({
        username,
        passwordHash: 'hash-abc',
      });

    it('deja agregar mientras haya lugar', async () => {
      await registrarConPlan(planCon(2), 'juan.perez');
      await expect(registrarConPlan(planCon(2), 'ana.soto')).resolves.toBeDefined();
    });

    it('corta al llegar al tope', async () => {
      await registrarConPlan(planCon(2), 'juan.perez');
      await registrarConPlan(planCon(2), 'ana.soto');

      await expect(registrarConPlan(planCon(2), 'luis.rojas')).rejects.toThrow(
        LimiteDeUsuariosAlcanzadoException,
      );
    });

    it('el mensaje dice cuántas incluye el plan y dónde sumar más, sin invitar a otro plan', async () => {
      await registrarConPlan(planCon(1), 'juan.perez');

      await expect(registrarConPlan(planCon(1), 'ana.soto')).rejects.toThrow(
        'Tu plan HiGestio incluye 1 persona. Para agregar más, suma personas adicionales en Mi plan.',
      );
    });

    it('desactivar a alguien libera su puesto', async () => {
      // Es lo que el dueño espera al reemplazar a una persona, y lo que dice el
      // mensaje del error.
      const primero = await registrarConPlan(planCon(2), 'juan.perez');
      await registrarConPlan(planCon(2), 'ana.soto');
      await new DesactivarUsuarioUseCase(repo, publisher).execute({ id: primero.id });

      await expect(registrarConPlan(planCon(2), 'luis.rojas')).resolves.toBeDefined();
    });

    it('el plan sin tope no corta nunca', async () => {
      await registrarConPlan(planCon(Infinity, 'Pro'), 'juan.perez');
      await registrarConPlan(planCon(Infinity, 'Pro'), 'ana.soto');

      await expect(
        registrarConPlan(planCon(Infinity, 'Pro'), 'luis.rojas'),
      ).resolves.toBeDefined();
    });

    it('sin puerto de plan no se aplica tope: el alta del admin inicial pasa igual', async () => {
      await registrar();
      await expect(registrar({ username: 'ana.soto' })).resolves.toBeDefined();
    });
  });

  describe('RegistrarUsuario', () => {
    it('crea el usuario y publica usuario.creado', async () => {
      await registrar();
      expect(publisher.nombres).toEqual(['usuario.creado']);
    });

    it('rechaza username duplicado', async () => {
      await registrar();
      await expect(registrar()).rejects.toThrow(UsernameDuplicadoException);
    });
  });

  describe('regla del último admin', () => {
    it('no permite desactivar al último admin activo', async () => {
      const { id } = await registrar({ username: 'admin', esAdmin: true });
      await expect(
        new DesactivarUsuarioUseCase(repo, publisher).execute({ id }),
      ).rejects.toThrow(UltimoAdminException);
    });

    it('permite desactivar un admin si hay otro admin activo', async () => {
      const { id } = await registrar({ username: 'admin', esAdmin: true });
      await registrar({ username: 'admin2', esAdmin: true });
      await expect(
        new DesactivarUsuarioUseCase(repo, publisher).execute({ id }),
      ).resolves.toBeUndefined();
    });

    it('no permite degradar al último admin', async () => {
      const { id } = await registrar({ username: 'admin', esAdmin: true });
      await expect(new DegradarAdminUseCase(repo).execute({ id })).rejects.toThrow(UltimoAdminException);
    });
  });

  describe('roles y módulos', () => {
    it('promover a admin falla si ya es admin', async () => {
      const { id } = await registrar({ username: 'admin', esAdmin: true });
      await expect(new PromoverAdminUseCase(repo).execute({ id })).rejects.toThrow(
        UsuarioYaEsAdminException,
      );
    });

    it('otorga y revoca módulos, reflejado en el acceso', async () => {
      const { id } = await registrar();
      const verificar = new VerificarAccesoUseCase(repo);
      expect(await verificar.execute({ usuarioId: id, modulo: 'ventas' })).toBe(false);
      await new OtorgarModulosUseCase(repo).execute({ id, modulos: ['ventas'] });
      expect(await verificar.execute({ usuarioId: id, modulo: 'ventas' })).toBe(true);
      await new RevocarModulosUseCase(repo).execute({ id, modulos: ['ventas'] });
      expect(await verificar.execute({ usuarioId: id, modulo: 'ventas' })).toBe(false);
    });

    it('un admin puede acceder a cualquier módulo', async () => {
      const { id } = await registrar({ username: 'admin', esAdmin: true });
      expect(await new VerificarAccesoUseCase(repo).execute({ usuarioId: id, modulo: 'dashboard' })).toBe(
        true,
      );
    });
  });

  it('lanza si el usuario no existe', async () => {
    await expect(new PromoverAdminUseCase(repo).execute({ id: 'no-existe' })).rejects.toThrow(
      UsuarioNoEncontradoException,
    );
  });

  describe('ListarUsuarios', () => {
    it('lista los usuarios del tenant sin exponer el passwordHash', async () => {
      await registrar({ username: 'admin', esAdmin: true, nombre: 'Admin' });
      await registrar({ username: 'vendedor1', modulos: ['ventas'] });

      const usuarios = await new ListarUsuariosUseCase(repo).execute();

      expect(usuarios).toHaveLength(2);
      expect(usuarios.map((u) => u.username).sort()).toEqual(['admin', 'vendedor1']);
      expect(usuarios.every((u) => !('passwordHash' in u))).toBe(true);
      const vendedor = usuarios.find((u) => u.username === 'vendedor1')!;
      expect(vendedor.modulosPermitidos).toEqual(['ventas']);
      expect(vendedor.esAdmin).toBe(false);
    });

    it('responde una lista vacía si el tenant no tiene usuarios', async () => {
      expect(await new ListarUsuariosUseCase(repo).execute()).toEqual([]);
    });
  });
});
