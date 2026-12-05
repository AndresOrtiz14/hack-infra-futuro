import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { Tenant } from './tenant.entity';
import { Dominio } from './dominio.entity';
import { EstadoTenant } from '../value-objects/estado-tenant.vo';
import { Plan } from '../value-objects/plan.vo';
import { Rubro } from '../value-objects/rubro.vo';
import { Subdominio } from '../value-objects/subdominio.vo';
import { TenantCreado } from '../events/tenant-creado.event';
import { TrialVencido } from '../events/trial-vencido.event';
import { RubroCambiado } from '../events/rubro-cambiado.event';
import { AdicionalesInvalidosException, NombreTenantVacioException, DominioInvalidoException, DominioDuplicadoException, TenantYaSuspendidoException, TenantNoEstaEnTrialException, TrialTodaviaVigenteException } from '../../tenancy.exceptions';

const HOY = new Date('2026-07-10T12:00:00.000Z');
const MS_POR_DIA = 24 * 60 * 60 * 1000;

function crearTenant(overrides: Partial<Parameters<typeof Tenant.crear>[0]> = {}): Tenant {
  return Tenant.crear(
    {
      nombre: 'Verdulería Norte',
      subdominio: Subdominio.crear('verduleria-norte'),
      rubro: Rubro.ALMACEN,
      hostnamePrincipal: 'verduleria-norte.higestio.com',
      ...overrides,
    },
    HOY,
  );
}

describe('Tenant (agregado)', () => {
  describe('RN-01 y RN-05: creación', () => {
    it('nace en trial de 30 días, plan inicio por defecto, y registra tenant.creado', () => {
      const tenant = crearTenant();

      expect(tenant.estado.equals(EstadoTenant.TRIAL)).toBe(true);
      expect(tenant.plan.equals(Plan.INICIO)).toBe(true);
      expect(tenant.trialHasta?.getTime()).toBe(HOY.getTime() + 30 * MS_POR_DIA);
      expect(tenant.rut).toBeNull();

      const eventos = tenant.pullDomainEvents();
      expect(eventos).toHaveLength(1);
      const evento = eventos[0] as TenantCreado;
      expect(evento.eventName).toBe('tenant.creado');
      expect(evento.aggregateId).toBe(tenant.id.toString());
      expect(evento.nombre).toBe('Verdulería Norte');
      expect(evento.subdominio).toBe('verduleria-norte');
      expect(evento.rubro).toBe('almacen');
      expect(evento.trialHasta).toEqual(tenant.trialHasta);
    });

    it('acepta RUT y plan explícitos', () => {
      const tenant = crearTenant({ rut: Rut.crear('76.123.456-0'), plan: Plan.PRO });
      expect(tenant.rut?.valor).toBe('76123456-0');
      expect(tenant.plan.equals(Plan.PRO)).toBe(true);
    });

    it('RN-01: rechaza nombre vacío o solo espacios', () => {
      expect(() => crearTenant({ nombre: '' })).toThrow(NombreTenantVacioException);
      expect(() => crearTenant({ nombre: '   ' })).toThrow(NombreTenantVacioException);
    });
  });

  describe('RN-06 y RN-07: dominios', () => {
    it('nace con exactamente un dominio, el principal', () => {
      const tenant = crearTenant();
      expect(tenant.dominios).toHaveLength(1);
      expect(tenant.dominioPrincipal.hostname).toBe('verduleria-norte.higestio.com');
      expect(tenant.dominioPrincipal.esPrincipal).toBe(true);
    });

    it('agregarDominio suma un secundario sin tocar el principal', () => {
      const tenant = crearTenant();
      tenant.agregarDominio('www.verdunorte.cl');
      expect(tenant.dominios).toHaveLength(2);
      expect(tenant.dominioPrincipal.hostname).toBe('verduleria-norte.higestio.com');
      expect(tenant.dominios.filter((d) => d.esPrincipal)).toHaveLength(1);
    });

    it('agregarDominio como principal degrada al principal anterior (uno y solo uno)', () => {
      const tenant = crearTenant();
      tenant.agregarDominio('verdunorte.cl', true);
      expect(tenant.dominioPrincipal.hostname).toBe('verdunorte.cl');
      expect(tenant.dominios.filter((d) => d.esPrincipal)).toHaveLength(1);
    });

    it('RN-07: rechaza hostname duplicado (normalizado) dentro del tenant', () => {
      const tenant = crearTenant();
      expect(() => tenant.agregarDominio('VERDULERIA-NORTE.higestio.com')).toThrow(
        DominioDuplicadoException,
      );
    });

    it('RN-07: rechaza hostname malformado', () => {
      const tenant = crearTenant();
      expect(() => tenant.agregarDominio('con espacio.cl')).toThrow(DominioInvalidoException);
      expect(() => tenant.agregarDominio('')).toThrow(DominioInvalidoException);
      expect(() => tenant.agregarDominio('-mal.cl')).toThrow(DominioInvalidoException);
    });
  });

  describe('RN-08: activarPlan', () => {
    it('desde trial pasa a activo con el plan elegido y apaga el trial', () => {
      const tenant = crearTenant();
      tenant.activarPlan(Plan.PYME);
      expect(tenant.estado.equals(EstadoTenant.ACTIVO)).toBe(true);
      expect(tenant.plan.equals(Plan.PYME)).toBe(true);
      expect(tenant.trialHasta).toBeNull();
    });

    it('reactiva un tenant suspendido o en solo lectura', () => {
      const suspendido = crearTenant();
      suspendido.suspender();
      suspendido.activarPlan(Plan.PRO);
      expect(suspendido.estado.esActivo()).toBe(true);

      const vencido = crearTenant();
      vencido.vencerTrial(new Date(HOY.getTime() + 31 * MS_POR_DIA));
      vencido.activarPlan(Plan.INICIO);
      expect(vencido.estado.esActivo()).toBe(true);
    });
  });

  describe('RN-09: suspender', () => {
    it('pasa a suspendido', () => {
      const tenant = crearTenant();
      tenant.suspender();
      expect(tenant.estado.esSuspendido()).toBe(true);
    });

    it('rechaza suspender dos veces', () => {
      const tenant = crearTenant();
      tenant.suspender();
      expect(() => tenant.suspender()).toThrow(TenantYaSuspendidoException);
    });
  });

  describe('RN-10: vencerTrial', () => {
    it('con la fecha cumplida pasa a solo_lectura y registra tenant.trial-vencido', () => {
      const tenant = crearTenant();
      const trialHasta = tenant.trialHasta as Date;
      tenant.pullDomainEvents(); // descarta el de creación

      tenant.vencerTrial(new Date(trialHasta.getTime())); // justo el día del vencimiento

      expect(tenant.estado.esSoloLectura()).toBe(true);
      const eventos = tenant.pullDomainEvents();
      expect(eventos).toHaveLength(1);
      const evento = eventos[0] as TrialVencido;
      expect(evento.eventName).toBe('tenant.trial-vencido');
      expect(evento.aggregateId).toBe(tenant.id.toString());
      expect(evento.trialHasta).toEqual(trialHasta);
    });

    it('rechaza vencer un trial todavía vigente', () => {
      const tenant = crearTenant();
      expect(() => tenant.vencerTrial(new Date(HOY.getTime() + 13 * MS_POR_DIA))).toThrow(
        TrialTodaviaVigenteException,
      );
      expect(tenant.estado.esTrial()).toBe(true);
    });

    it('rechaza vencer el trial de un tenant que no está en trial', () => {
      const tenant = crearTenant();
      tenant.activarPlan(Plan.PYME);
      expect(() => tenant.vencerTrial(new Date(HOY.getTime() + 30 * MS_POR_DIA))).toThrow(
        TenantNoEstaEnTrialException,
      );
    });
  });

  describe('RN-11: cambiarRubro', () => {
    it('cambia el rubro y registra tenant.rubro-cambiado con anterior y nuevo', () => {
      const tenant = crearTenant();
      tenant.pullDomainEvents();

      tenant.cambiarRubro(Rubro.PANADERIA);

      expect(tenant.rubro.equals(Rubro.PANADERIA)).toBe(true);
      const eventos = tenant.pullDomainEvents();
      expect(eventos).toHaveLength(1);
      const evento = eventos[0] as RubroCambiado;
      expect(evento.eventName).toBe('tenant.rubro-cambiado');
      expect(evento.aggregateId).toBe(tenant.id.toString());
      expect(evento.rubroAnterior).toBe('almacen');
      expect(evento.rubroNuevo).toBe('panaderia');
    });

    it('con el mismo rubro es no-op: sin evento', () => {
      const tenant = crearTenant();
      tenant.pullDomainEvents();
      tenant.cambiarRubro(Rubro.ALMACEN);
      expect(tenant.rubro.equals(Rubro.ALMACEN)).toBe(true);
      expect(tenant.pullDomainEvents()).toHaveLength(0);
    });
  });

  describe('desdePersistencia', () => {
    it('rehidrata sin eventos ni validaciones de transición', () => {
      const id = UniqueEntityId.desde('tenant-1');
      const tenant = Tenant.desdePersistencia(
        {
          nombre: 'Botillería Sur',
          subdominio: Subdominio.crear('botilleria-sur'),
          rut: null,
          rubro: Rubro.BOTILLERIA,
          plan: Plan.PYME,
          estado: EstadoTenant.SUSPENDIDO,
          trialHasta: null,
          dominios: [
            Dominio.desdePersistencia(
              { hostname: 'botilleria-sur.higestio.com', esPrincipal: true },
              UniqueEntityId.desde('dominio-1'),
            ),
          ],
        },
        id,
      );
      expect(tenant.id.toString()).toBe('tenant-1');
      expect(tenant.estado.esSuspendido()).toBe(true);
      expect(tenant.domainEvents).toHaveLength(0);
    });
  });
  describe('quedoSinPlanPorLaPrueba: a quién le toca el aviso de fin de la prueba', () => {
    const DESPUES = new Date(HOY.getTime() + 31 * MS_POR_DIA);

    it('sí al que se le venció la prueba y no eligió plan', () => {
      const tenant = crearTenant();
      tenant.vencerTrial(DESPUES);
      expect(tenant.quedoSinPlanPorLaPrueba()).toBe(true);
    });

    it('no al que la plataforma activó a mano después de vencer', () => {
      const tenant = crearTenant();
      tenant.vencerTrial(DESPUES);
      tenant.activarPlan(Plan.PYME);
      expect(tenant.quedoSinPlanPorLaPrueba()).toBe(false);
    });

    it('no al que pagó, ni al que sigue probando', () => {
      const pagado = crearTenant();
      pagado.vencerTrial(DESPUES);
      pagado.registrarPago(Plan.INICIO, new Date(DESPUES.getTime() + 30 * MS_POR_DIA));
      expect(pagado.quedoSinPlanPorLaPrueba()).toBe(false);
      expect(crearTenant().quedoSinPlanPorLaPrueba()).toBe(false);
    });

    it('no al que quedó en modo consulta porque se le venció lo pagado', () => {
      const tenant = crearTenant();
      tenant.registrarPago(Plan.INICIO, HOY);
      tenant.vencerSiCorresponde(DESPUES, 3);
      expect(tenant.estado.esSoloLectura()).toBe(true);
      expect(tenant.quedoSinPlanPorLaPrueba()).toBe(false);
    });
  });

  describe('el mes gratis del plan anual: la prueba llega hasta el primer cobro', () => {
    const PRIMER_COBRO = new Date(HOY.getTime() + 44 * MS_POR_DIA);

    it('en prueba, la estira hasta el primer cobro', () => {
      const tenant = crearTenant();
      expect(tenant.cubrirPruebaHasta(PRIMER_COBRO)).toBe(true);
      expect(tenant.trialHasta?.getTime()).toBe(PRIMER_COBRO.getTime());
      expect(tenant.estado.esTrial()).toBe(true);
    });

    it('repetirlo con la misma fecha no suma días: la vuelta y la revisión pueden llegar las dos', () => {
      const tenant = crearTenant();
      tenant.cubrirPruebaHasta(PRIMER_COBRO);
      expect(tenant.cubrirPruebaHasta(PRIMER_COBRO)).toBe(false);
      expect(tenant.trialHasta?.getTime()).toBe(PRIMER_COBRO.getTime());
    });

    it('no acorta una prueba que ya iba más lejos', () => {
      const tenant = crearTenant();
      expect(tenant.cubrirPruebaHasta(new Date(HOY.getTime() + 3 * MS_POR_DIA))).toBe(false);
      expect(tenant.trialHasta?.getTime()).toBe(HOY.getTime() + 30 * MS_POR_DIA);
    });

    it('al que quedó en modo consulta por la prueba vencida lo vuelve a dejar vendiendo', () => {
      const tenant = crearTenant();
      tenant.vencerTrial(new Date(HOY.getTime() + 31 * MS_POR_DIA));
      expect(tenant.estado.esSoloLectura()).toBe(true);

      expect(tenant.cubrirPruebaHasta(PRIMER_COBRO)).toBe(true);
      expect(tenant.estado.esTrial()).toBe(true);
      expect(tenant.trialHasta?.getTime()).toBe(PRIMER_COBRO.getTime());
    });

    it('al que ya pagó alguna vez no lo toca: el mes gratis es solo para el que nunca activó un plan', () => {
      const tenant = crearTenant();
      tenant.registrarPago(Plan.INICIO, new Date(HOY.getTime() + 10 * MS_POR_DIA));
      expect(tenant.cubrirPruebaHasta(PRIMER_COBRO)).toBe(false);
      expect(tenant.estado.esActivo()).toBe(true);
      expect(tenant.trialHasta).toBeNull();
    });

    it('a uno suspendido no lo toca', () => {
      const tenant = crearTenant();
      tenant.suspender();
      expect(tenant.cubrirPruebaHasta(PRIMER_COBRO)).toBe(false);
      expect(tenant.estado.esSuspendido()).toBe(true);
    });
  });

  describe('adicionales con baja programada', () => {
    const DOS = { sucursales: 2, usuarios: 0, packs: 0 };
    const UNA = { sucursales: 1, usuarios: 0, packs: 0 };
    const BAJAN_EL = new Date(HOY.getTime() + 10 * MS_POR_DIA);

    it('lo pagado sigue vigente hasta la fecha, y ese día ya es lo que queda, sin que nadie lo mueva', () => {
      const tenant = crearTenant();
      tenant.definirAdicionales(DOS);
      tenant.programarBajaDeAdicionales(UNA, BAJAN_EL, HOY);

      expect(tenant.adicionalesEl(HOY)).toEqual(DOS);
      expect(tenant.bajaDeAdicionalesPendienteEl(HOY)).toEqual({ proximos: UNA, bajanEl: BAJAN_EL });
      expect(tenant.adicionalesEl(BAJAN_EL)).toEqual(UNA);
      expect(tenant.bajaDeAdicionalesPendienteEl(BAJAN_EL)).toBeNull();
    });

    it('definir adicionales borra la baja que hubiera', () => {
      const tenant = crearTenant();
      tenant.definirAdicionales(DOS);
      tenant.programarBajaDeAdicionales(UNA, BAJAN_EL, HOY);
      tenant.definirAdicionales(DOS);

      expect(tenant.adicionalesEl(BAJAN_EL)).toEqual(DOS);
      expect(tenant.adicionalesProximos).toBeNull();
      expect(tenant.adicionalesBajanEl).toBeNull();
    });

    it('si la baja anterior ya llegó, la siguiente parte desde lo que quedó', () => {
      const tenant = crearTenant();
      tenant.definirAdicionales(DOS);
      tenant.programarBajaDeAdicionales(UNA, BAJAN_EL, HOY);
      const mesSiguiente = new Date(BAJAN_EL.getTime() + 30 * MS_POR_DIA);
      tenant.programarBajaDeAdicionales({ sucursales: 0, usuarios: 0, packs: 0 }, mesSiguiente, new Date(BAJAN_EL.getTime() + MS_POR_DIA));

      expect(tenant.adicionalesEl(new Date(BAJAN_EL.getTime() + MS_POR_DIA))).toEqual(UNA);
    });

    it('una cantidad que no sirve no se programa', () => {
      const tenant = crearTenant();
      expect(() => tenant.programarBajaDeAdicionales({ sucursales: -1, usuarios: 0, packs: 0 }, BAJAN_EL, HOY)).toThrow(
        AdicionalesInvalidosException,
      );
    });
  });
});
