import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { Tenant } from '../../domain/entities/tenant.entity';
import { Dominio } from '../../domain/entities/dominio.entity';
import { ConfiguracionTenant } from '../../domain/entities/configuracion-tenant.entity';
import { EstadoTenant } from '../../domain/value-objects/estado-tenant.vo';
import { Plan } from '../../domain/value-objects/plan.vo';
import { Rubro } from '../../domain/value-objects/rubro.vo';
import { Subdominio } from '../../domain/value-objects/subdominio.vo';
import { InMemoryTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-tenant.repository';
import { InMemoryConfiguracionTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-configuracion-tenant.repository';
import { SinPasarelaAdapter } from '../../infrastructure/adapters/sin-pasarela.adapter';
import {
  PlanNoSeOfreceException,
  PruebaNoSeExtiendeException,
  TenantNoEncontradoException,
  TenantNoEstaSuspendidoException,
} from '../../tenancy.exceptions';
import { SuspenderTenantUseCase } from '../tenant/suspender-tenant.use-case';
import { ReactivarTenantUseCase } from '../tenant/reactivar-tenant.use-case';
import { FichaDeNegocio, NegociosDeLaPlataformaPort } from '../ports/negocios-de-la-plataforma.port';
import { ExtenderPruebaUseCase } from './extender-prueba.use-case';
import { CambiarPlanDelNegocioUseCase } from './cambiar-plan-del-negocio.use-case';
import { ListarNegociosDeLaPlataformaUseCase } from './listar-negocios-de-la-plataforma.use-case';
import { ConsultarMiPlanUseCase } from '../plan/consultar-mi-plan.use-case';
import { CobroDelPlanPort } from '../ports/cobro-del-plan.port';

const HOY = new Date('2026-09-15T15:00:00.000Z');
const MS_POR_DIA = 24 * 60 * 60 * 1000;
const enDias = (dias: number) => new Date(HOY.getTime() + dias * MS_POR_DIA);

const scopeSinCambiarContexto = {
  ejecutarEn: <T,>(_tenantId: string, trabajo: () => Promise<T>) => trabajo(),
};

function negocio(props: { estado: EstadoTenant; trialHasta: Date | null; pagadoHasta?: Date | null }): Tenant {
  return Tenant.desdePersistencia(
    {
      nombre: 'Almacén Rosa',
      subdominio: Subdominio.crear('almacen-rosa'),
      rut: null,
      rubro: Rubro.ALMACEN,
      plan: Plan.INICIO,
      dominios: [Dominio.crear('almacen-rosa.higestio.com', true)],
      ...props,
    },
    UniqueEntityId.crear(),
  );
}

describe('Consola de la plataforma · casos de uso (O4)', () => {
  let tenants: InMemoryTenantRepository;

  beforeEach(() => {
    tenants = new InMemoryTenantRepository();
  });

  describe('extender la prueba (O4-RF5)', () => {
    const extender = (tenant: Tenant, dias: number) =>
      new ExtenderPruebaUseCase(tenants).execute({ tenantId: tenant.id.toString(), dias, ahora: HOY });

    it('en prueba, cuenta desde el fin de la prueba si todavía no llega', async () => {
      const tenant = negocio({ estado: EstadoTenant.TRIAL, trialHasta: enDias(4) });
      await tenants.guardar(tenant);

      const salida = await extender(tenant, 7);

      expect(salida).toEqual({ estado: 'trial', pruebaHasta: enDias(11).toISOString() });
    });

    it('vencida por la prueba, cuenta desde hoy y vuelve a probar', async () => {
      const tenant = negocio({ estado: EstadoTenant.SOLO_LECTURA, trialHasta: enDias(-20) });
      await tenants.guardar(tenant);

      const salida = await extender(tenant, 7);

      expect(salida).toEqual({ estado: 'trial', pruebaHasta: enDias(7).toISOString() });
    });

    it('a quien ya pagó no: sus días se dan con un pago', async () => {
      const tenant = negocio({ estado: EstadoTenant.SOLO_LECTURA, trialHasta: null, pagadoHasta: enDias(-10) });
      await tenants.guardar(tenant);

      await expect(extender(tenant, 7)).rejects.toThrow(PruebaNoSeExtiendeException);
    });

    it('a un activo tampoco, ni a uno suspendido', async () => {
      const activo = negocio({ estado: EstadoTenant.ACTIVO, trialHasta: null });
      const suspendido = negocio({ estado: EstadoTenant.SUSPENDIDO, trialHasta: enDias(3) });
      await tenants.guardar(activo);
      await tenants.guardar(suspendido);

      await expect(extender(activo, 7)).rejects.toThrow(PruebaNoSeExtiendeException);
      await expect(extender(suspendido, 7)).rejects.toThrow(PruebaNoSeExtiendeException);
    });

    it('reinicia los avisos de vencimiento', async () => {
      const tenant = Tenant.desdePersistencia(
        {
          nombre: 'Almacén Rosa',
          subdominio: Subdominio.crear('almacen-rosa'),
          rut: null,
          rubro: Rubro.ALMACEN,
          plan: Plan.INICIO,
          estado: EstadoTenant.TRIAL,
          trialHasta: enDias(1),
          ultimoUmbralAvisado: 1,
          dominios: [],
        },
        UniqueEntityId.crear(),
      );
      await tenants.guardar(tenant);

      await extender(tenant, 10);

      expect(tenant.ultimoUmbralAvisado).toBeNull();
    });

    it('un negocio que no existe es 404', async () => {
      await expect(
        new ExtenderPruebaUseCase(tenants).execute({ tenantId: UniqueEntityId.crear().toString(), dias: 3 }),
      ).rejects.toThrow(TenantNoEncontradoException);
    });
  });

  describe('suspender y reactivar (O4-RF6)', () => {
    const suspender = (t: Tenant) => new SuspenderTenantUseCase(tenants).execute({ tenantId: t.id.toString() });
    const reactivar = (t: Tenant, publisher = new InMemoryEventPublisher()) =>
      new ReactivarTenantUseCase(tenants, publisher, scopeSinCambiarContexto, () => 3).execute({
        tenantId: t.id.toString(),
        ahora: HOY,
      });

    it('DON CLAUDIO suspendido y reactivado vuelve a activo, aunque su fecha de prueba sea vieja', async () => {
      const donClaudio = negocio({ estado: EstadoTenant.ACTIVO, trialHasta: enDias(-60), pagadoHasta: null });
      await tenants.guardar(donClaudio);

      await suspender(donClaudio);
      const salida = await reactivar(donClaudio);

      expect(salida.estado).toBe('activo');
    });

    it('en prueba vigente vuelve a prueba', async () => {
      const tenant = negocio({ estado: EstadoTenant.TRIAL, trialHasta: enDias(5) });
      await tenants.guardar(tenant);

      await suspender(tenant);

      expect((await reactivar(tenant)).estado).toBe('trial');
    });

    it('si mientras estuvo suspendido se le acabó la prueba y la gracia, queda en modo consulta al tiro', async () => {
      const tenant = negocio({ estado: EstadoTenant.TRIAL, trialHasta: enDias(-10) });
      await tenants.guardar(tenant);
      await suspender(tenant);
      const publisher = new InMemoryEventPublisher();

      expect((await reactivar(tenant, publisher)).estado).toBe('solo_lectura');
      expect(publisher.nombres).toEqual(['tenant.trial-vencido']);
    });

    it('reactivar a uno que no está suspendido es un error, no un cambio silencioso', async () => {
      const tenant = negocio({ estado: EstadoTenant.ACTIVO, trialHasta: null });
      await tenants.guardar(tenant);

      await expect(reactivar(tenant)).rejects.toThrow(TenantNoEstaSuspendidoException);
    });

    it('una suspensión de antes de anotar el estado se deduce de las fechas', async () => {
      const conPago = negocio({ estado: EstadoTenant.SUSPENDIDO, trialHasta: null, pagadoHasta: enDias(20) });
      const sinNada = negocio({ estado: EstadoTenant.SUSPENDIDO, trialHasta: null, pagadoHasta: null });
      await tenants.guardar(conPago);
      await tenants.guardar(sinNada);

      expect((await reactivar(conPago)).estado).toBe('activo');
      expect((await reactivar(sinNada)).estado).toBe('activo');
    });
  });

  describe('cambiar el plan (O4-RF7)', () => {
    it('Pyme, que todavía llega de un front de antes, se entiende como el plan único, sin tocar el estado ni los módulos', async () => {
      const configuraciones = new InMemoryConfiguracionTenantRepository();
      const tenant = negocio({ estado: EstadoTenant.SOLO_LECTURA, trialHasta: enDias(-9) });
      await tenants.guardar(tenant);
      await configuraciones.guardar(ConfiguracionTenant.crear(tenant.id, Rubro.ALMACEN, 'inicio'));
      const antes = (await configuraciones.buscarPorTenantId(tenant.id))!.modulosActivos;

      const salida = await new CambiarPlanDelNegocioUseCase(tenants, configuraciones).execute({
        tenantId: tenant.id.toString(),
        plan: 'inicio',
      });

      expect(salida).toEqual({ plan: 'inicio', estado: 'solo_lectura' });
      expect((await configuraciones.buscarPorTenantId(tenant.id))!.modulosActivos).toEqual(antes);
    });

    it('a Pro no se pasa a nadie; al que está en Pro sí se lo pasa al plan único', async () => {
      const configuraciones = new InMemoryConfiguracionTenantRepository();
      const cambiarPlan = new CambiarPlanDelNegocioUseCase(tenants, configuraciones);
      const enInicio = negocio({ estado: EstadoTenant.ACTIVO, trialHasta: null });
      const enPro = Tenant.desdePersistencia(
        {
          nombre: 'Negocio en Pro',
          subdominio: Subdominio.crear('negocio-en-pro'),
          rut: null,
          rubro: Rubro.ALMACEN,
          plan: Plan.PRO,
          estado: EstadoTenant.ACTIVO,
          trialHasta: null,
          dominios: [],
        },
        UniqueEntityId.crear(),
      );
      await tenants.guardar(enInicio);
      await tenants.guardar(enPro);

      await expect(cambiarPlan.execute({ tenantId: enInicio.id.toString(), plan: 'pro' })).rejects.toThrow(
        PlanNoSeOfreceException,
      );
      expect(enInicio.plan.codigo).toBe('inicio');
      await expect(cambiarPlan.execute({ tenantId: enPro.id.toString(), plan: 'inicio' })).resolves.toEqual({
        plan: 'inicio',
        estado: 'activo',
      });
    });
  });

  describe('la lista de negocios (O4-RF3)', () => {
    it('agrega a cada ficha el mismo aviso que ve el negocio, y la suscripción', async () => {
      const ficha: FichaDeNegocio = {
        id: UniqueEntityId.crear().toString(),
        nombre: 'Botillería Norte',
        subdominio: 'botilleria-norte',
        rubro: 'botilleria',
        plan: 'inicio',
        estado: 'trial',
        creadoEl: enDias(-12),
        trialHasta: enDias(2),
        pagadoHasta: null,
        productos: 120,
        ventas: 40,
        ultimaVenta: enDias(-1),
        correoDueno: 'dueno@norte.cl',
        correoConfirmado: false,
        ultimoCobro: null,
      };
      const negocios: NegociosDeLaPlataformaPort = { listarCruzandoNegocios: () => Promise.resolve([ficha]) };

      const [fila] = await new ListarNegociosDeLaPlataformaUseCase(negocios, new SinPasarelaAdapter(), () => 3).execute(HOY);

      expect(fila).toMatchObject({
        id: ficha.id,
        estado: 'trial',
        pruebaHasta: enDias(2).toISOString(),
        productos: 120,
        ventas: 40,
        correoDueno: 'dueno@norte.cl',
        correoConfirmado: false,
        suscripcion: null,
        aviso: 'por_vencer',
        diasRestantes: 2,
      });
    });

    /**
     * Lo que Danilo necesita ver de un vistazo del que dejó de pagar: cuál fue
     * el último cobro que salió, hasta cuándo lo dejó pagado (desde ahí viene
     * el problema) y hasta cuándo puede seguir vendiendo con la gracia.
     */
    it('trae el último cobro que salió y hasta cuándo alcanza la gracia', async () => {
      const ficha: FichaDeNegocio = {
        id: UniqueEntityId.crear().toString(),
        nombre: 'Botillería Norte',
        subdominio: 'botilleria-norte',
        rubro: 'botilleria',
        plan: 'inicio',
        estado: 'activo',
        creadoEl: enDias(-90),
        trialHasta: null,
        pagadoHasta: enDias(-4),
        productos: 120,
        ventas: 40,
        ultimaVenta: enDias(-1),
        correoDueno: 'dueno@norte.cl',
        correoConfirmado: true,
        ultimoCobro: { fecha: enDias(-34), monto: 39_990, plan: 'inicio', cubreHasta: enDias(-4) },
      };
      const negocios: NegociosDeLaPlataformaPort = { listarCruzandoNegocios: () => Promise.resolve([ficha]) };

      const [fila] = await new ListarNegociosDeLaPlataformaUseCase(negocios, new SinPasarelaAdapter(), () => 3).execute(HOY);

      expect(fila.ultimoCobro).toEqual({
        fecha: enDias(-34).toISOString(),
        monto: 39_990,
        plan: 'inicio',
        cubreHasta: enDias(-4).toISOString(),
      });
      // Lo pagado tiene 30 días de gracia (02-11-2026): vencido hace 4, le quedan 26.
      expect(fila.graciaHasta).toBe(enDias(26).toISOString());
    });

    // #158 de la lista del 29-11: la consola contaba la gracia sin los 7 días de
    // reintento de la tarjeta, y mostraba otra fecha que la que ve el negocio.
    it('con la tarjeta rebotada, la gracia de la consola es la misma que ve el negocio en Mi plan', async () => {
      const tenant = negocio({ estado: EstadoTenant.TRIAL, trialHasta: enDias(-1) });
      await tenants.guardar(tenant);
      const ficha: FichaDeNegocio = {
        id: tenant.id.toString(),
        nombre: 'Almacén Rosa',
        subdominio: 'almacen-rosa',
        rubro: 'almacen',
        plan: 'inicio',
        estado: 'trial',
        creadoEl: enDias(-31),
        trialHasta: enDias(-1),
        pagadoHasta: null,
        productos: 0,
        ventas: 0,
        ultimaVenta: null,
        correoDueno: null,
        correoConfirmado: false,
        ultimoCobro: null,
      };
      const negocios: NegociosDeLaPlataformaPort = { listarCruzandoNegocios: () => Promise.resolve([ficha]) };
      const rebotada: CobroDelPlanPort = {
        consultar: () =>
          Promise.resolve({
            pasarela: 'flow',
            suscripcion: { estado: 'con_problemas', periodicidad: 'anual', tarjeta: null, proximoCobro: null, mesGratisHasta: null },
          }),
      };
      const tres = () => 3;
      const siete = () => 7;

      const [fila] = await new ListarNegociosDeLaPlataformaUseCase(negocios, rebotada, tres, () => 30, () => 15, siete).execute(HOY);
      const miPlan = await new ConsultarMiPlanUseCase(tenants, rebotada, tres, siete, () => 30, () => 15).execute(
        tenant.id.toString(),
        HOY,
      );

      // Vencida ayer: 3 de gracia más 7 mientras la pasarela reintenta.
      expect(fila.graciaHasta).toBe(enDias(9).toISOString());
      expect(fila.graciaHasta).toBe(miPlan.graciaHasta);
      expect(fila.aviso).toBe(miPlan.aviso);
    });

    // #157 de la lista del 29-11: la consola enciende adicionales a mano, y
    // para eso tiene que saber cuántos tiene hoy.
    it('trae los adicionales que tiene hoy, y sin dato, ninguno', async () => {
      const base: FichaDeNegocio = {
        id: UniqueEntityId.crear().toString(),
        nombre: 'Minimarket',
        subdominio: 'minimarket',
        rubro: 'minimarket',
        plan: 'inicio',
        estado: 'activo',
        creadoEl: enDias(-90),
        trialHasta: null,
        pagadoHasta: null,
        productos: 0,
        ventas: 0,
        ultimaVenta: null,
        correoDueno: null,
        correoConfirmado: false,
        ultimoCobro: null,
      };
      const negocios: NegociosDeLaPlataformaPort = {
        listarCruzandoNegocios: () =>
          Promise.resolve([{ ...base, adicionales: { sucursales: 1, usuarios: 2, packs: 0 } }, { ...base, id: 'otro' }]),
      };

      const [con, sin] = await new ListarNegociosDeLaPlataformaUseCase(negocios, new SinPasarelaAdapter(), () => 3).execute(HOY);

      expect(con.adicionales).toEqual({ sucursales: 1, usuarios: 2, packs: 0 });
      expect(sin.adicionales).toEqual({ sucursales: 0, usuarios: 0, packs: 0 });
    });
  });
});
