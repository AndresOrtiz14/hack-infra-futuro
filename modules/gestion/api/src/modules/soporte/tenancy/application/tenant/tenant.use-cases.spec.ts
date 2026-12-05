import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { InMemoryTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-tenant.repository';
import { InMemoryConfiguracionTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-configuracion-tenant.repository';
import { InMemorySucursalRepository } from '../../infrastructure/persistence/in-memory/in-memory-sucursal.repository';
import { SubdominioReservadoException, TenantYaSuspendidoException, SubdominioNoDisponibleException, PlanNoSeOfreceException } from '../../tenancy.exceptions';
import { RegistrarTenantUseCase } from './registrar-tenant.use-case';
import { ActivarPlanTenantUseCase } from './activar-plan-tenant.use-case';
import { SuspenderTenantUseCase } from './suspender-tenant.use-case';
import { VencerTrialsUseCase } from './vencer-trials.use-case';
import { ConsultarTenantUseCase } from './consultar-tenant.use-case';

/**
 * Doble de `ScopeDeTenantPort` que abre el contexto DE VERDAD: es lo que el
 * adaptador real hace, y hay un test que verifica justamente que cada
 * `trial.vencido` se publique dentro del negocio correcto. Un doble que
 * ejecutara el trabajo pelado dejaria pasar el bug que el puerto existe para
 * cerrar.
 */
const scopeDirecto = {
  ejecutarEn: <T,>(tenantId: string, trabajo: () => Promise<T>) =>
    TenantContext.run(tenantId, trabajo),
};

describe('Tenant · casos de uso', () => {
  let tenants: InMemoryTenantRepository;
  let configuraciones: InMemoryConfiguracionTenantRepository;
  let sucursales: InMemorySucursalRepository;
  let publisher: InMemoryEventPublisher;

  beforeEach(() => {
    tenants = new InMemoryTenantRepository();
    configuraciones = new InMemoryConfiguracionTenantRepository();
    sucursales = new InMemorySucursalRepository();
    publisher = new InMemoryEventPublisher();
  });

  const registrar = (subdominio = 'mi-almacen') =>
    new RegistrarTenantUseCase(tenants, configuraciones, sucursales, publisher).execute({
      nombre: 'Mi Almacén',
      subdominio,
      rubro: 'botilleria',
    });

  describe('RegistrarTenant', () => {
    it('crea el tenant en trial, provisiona su configuración y publica tenant.creado', async () => {
      const { id, hostname } = await registrar();
      expect(hostname).toBe('mi-almacen.higestio.com');
      expect(publisher.nombres).toEqual(['tenant.creado']);
      const dto = await new ConsultarTenantUseCase(tenants).execute({ id });
      expect(dto).toMatchObject({ estado: 'trial', rubro: 'botilleria' });
      expect(await configuraciones.buscarPorTenantId(UniqueEntityId.desde(id))).not.toBeNull();
    });

    it('rechaza un subdominio ya usado', async () => {
      await registrar('almacen-sur');
      await expect(registrar('almacen-sur')).rejects.toThrow(SubdominioNoDisponibleException);
    });

    it('rechaza un subdominio reservado (dominio)', async () => {
      await expect(registrar('www')).rejects.toThrow(SubdominioReservadoException);
    });

    it('nace con los módulos de lo que contestó en las preguntas del alta, y las guarda', async () => {
      // Una botillería que fía y no lleva la caja: lo contrario de lo que su
      // rubro deja marcado.
      const { id } = await new RegistrarTenantUseCase(tenants, configuraciones, sucursales, publisher).execute({
        nombre: 'La Esquina',
        subdominio: 'la-esquina',
        rubro: 'botilleria',
        respuestas: { fiado: true, caja: false },
      });
      const config = await configuraciones.buscarPorTenantId(UniqueEntityId.desde(id));
      expect(config?.modulosActivos).toEqual(expect.arrayContaining(['clientes', 'cuenta_corriente']));
      expect(config?.modulosActivos).not.toContain('tesoreria');
      expect(config?.respuestasDelAlta).toMatchObject({ fiado: true, caja: false, envases: true });
    });
  });

  describe('plan y estado', () => {
    it('activar un plan saca al tenant del trial', async () => {
      const { id } = await registrar();
      await new ActivarPlanTenantUseCase(tenants).execute({ tenantId: id, plan: 'inicio' });
      const dto = await new ConsultarTenantUseCase(tenants).execute({ id });
      expect(dto).toMatchObject({ estado: 'activo', plan: 'inicio' });
    });

    it('el alta con Pyme, que todavía llega de un front de antes, nace en el plan único', async () => {
      const { id } = await new RegistrarTenantUseCase(tenants, configuraciones, sucursales, publisher).execute({
        nombre: 'La Esquina',
        subdominio: 'la-esquina-pyme',
        rubro: 'almacen',
        plan: 'pyme',
      });

      expect(await new ConsultarTenantUseCase(tenants).execute({ id })).toMatchObject({ plan: 'inicio' });
    });

    it('activar el plan desde la consola deja encendido lo que contestó', async () => {
      const { id } = await new RegistrarTenantUseCase(tenants, configuraciones, sucursales, publisher).execute({
        nombre: 'La Esquina',
        subdominio: 'la-esquina-plan',
        rubro: 'almacen',
        respuestas: { promociones: true },
      });

      await new ActivarPlanTenantUseCase(tenants, configuraciones).execute({ tenantId: id, plan: 'inicio' });

      const despues = await configuraciones.buscarPorTenantId(UniqueEntityId.desde(id));
      expect(despues?.modulosActivos).toContain('promociones');
    });

    it('Pro ya no se activa: el negocio sigue como estaba', async () => {
      const { id } = await registrar();

      await expect(new ActivarPlanTenantUseCase(tenants).execute({ tenantId: id, plan: 'pro' })).rejects.toThrow(
        PlanNoSeOfreceException,
      );

      const dto = await new ConsultarTenantUseCase(tenants).execute({ id });
      expect(dto).toMatchObject({ estado: 'trial', plan: 'inicio' });
    });

    it('suspender dos veces lanza', async () => {
      const { id } = await registrar();
      const uc = new SuspenderTenantUseCase(tenants);
      await uc.execute({ tenantId: id });
      await expect(uc.execute({ tenantId: id })).rejects.toThrow(TenantYaSuspendidoException);
    });
  });

  describe('VencerTrials (cron)', () => {
    it('pasa a solo-lectura los trials vencidos y publica trial.vencido', async () => {
      await registrar();
      const futuro = new Date('2030-01-01');
      const { vencidos } = await new VencerTrialsUseCase(tenants, publisher, scopeDirecto).execute({ hoy: futuro });
      expect(vencidos).toBe(1);
      expect(publisher.nombres).toContain('tenant.trial-vencido');
    });

    it('publica cada trial.vencido DENTRO del contexto de su negocio (P7, auditoría 24-08)', async () => {
      // Antes el barrido corría sin abrir contexto y el aviso "tu prueba
      // terminó" se escribía bajo el tenant fantasma __default__: el dueño no
      // podía vender y no tenía ningún aviso que se lo explicara.
      const a = await registrar('almacen-a');
      const b = await registrar('almacen-b');
      const contextos: string[] = [];
      const publisherQueMiraElContexto: EventPublisher = {
        publish: async (eventos) => {
          for (const evento of eventos) {
            contextos.push(`${evento.eventName}@${TenantContext.currentTenantId()}`);
          }
        },
      };

      const { vencidos } = await new VencerTrialsUseCase(tenants, publisherQueMiraElContexto, scopeDirecto).execute({
        hoy: new Date('2030-01-01'),
      });

      expect(vencidos).toBe(2);
      expect(contextos.sort()).toEqual(
        [`tenant.trial-vencido@${a.id}`, `tenant.trial-vencido@${b.id}`].sort(),
      );
    });

    it('un negocio que falla no deja sin vencer a los demás', async () => {
      const a = await registrar('almacen-a');
      await registrar('almacen-b');
      const guardarReal = tenants.guardar.bind(tenants);
      jest.spyOn(tenants, 'guardar').mockImplementation(async (tenant) => {
        if (tenant.id.toString() === a.id) throw new Error('hipo de la base');
        return guardarReal(tenant);
      });

      const { vencidos } = await new VencerTrialsUseCase(tenants, publisher, scopeDirecto).execute({
        hoy: new Date('2030-01-01'),
      });

      // El que falló no se cuenta como vencido; el otro venció igual.
      expect(vencidos).toBe(1);
      expect(publisher.nombres).toContain('tenant.trial-vencido');
    });
  });

  describe('sin dominio propio (16-09-2026)', () => {
    it('el negocio nace con su subdominio como dirección principal, y es la única', async () => {
      const { id, hostname } = await registrar('almacen-norte');

      const dto = await new ConsultarTenantUseCase(tenants).execute({ id });

      expect(hostname).toBe('almacen-norte.higestio.com');
      expect(dto!.dominioPrincipal).toBe('almacen-norte.higestio.com');
    });
  });
});
