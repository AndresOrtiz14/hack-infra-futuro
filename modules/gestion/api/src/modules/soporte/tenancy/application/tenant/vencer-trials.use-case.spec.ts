import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { Tenant } from '../../domain/entities/tenant.entity';
import { Dominio } from '../../domain/entities/dominio.entity';
import { EstadoTenant } from '../../domain/value-objects/estado-tenant.vo';
import { Plan } from '../../domain/value-objects/plan.vo';
import { Rubro } from '../../domain/value-objects/rubro.vo';
import { Subdominio } from '../../domain/value-objects/subdominio.vo';
import { InMemoryTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-tenant.repository';
import { VencerTrialsUseCase } from './vencer-trials.use-case';
import { ConsultarMiPlanUseCase } from '../plan/consultar-mi-plan.use-case';

const HOY = new Date('2026-09-15T15:00:00.000Z');
const MS_POR_DIA = 24 * 60 * 60 * 1000;
const haceDias = (dias: number) => new Date(HOY.getTime() - dias * MS_POR_DIA);

const scopeSinCambiarContexto = {
  ejecutarEn: <T,>(_tenantId: string, trabajo: () => Promise<T>) => trabajo(),
};

function negocio(props: { estado: EstadoTenant; trialHasta: Date | null; pagadoHasta?: Date | null }): Tenant {
  const subdominio = `negocio-${Math.random().toString(36).slice(2, 8)}`;
  return Tenant.desdePersistencia(
    {
      nombre: 'Negocio',
      subdominio: Subdominio.crear(subdominio),
      rut: null,
      rubro: Rubro.BOTILLERIA,
      plan: Plan.INICIO,
      dominios: [Dominio.crear(`${subdominio}.higestio.com`, true)],
      ...props,
    },
    UniqueEntityId.crear(),
  );
}

describe('VencerTrials · la prueba se cumple (O2-RF2)', () => {
  let tenants: InMemoryTenantRepository;
  let publisher: InMemoryEventPublisher;
  let vencer: VencerTrialsUseCase;

  beforeEach(() => {
    tenants = new InMemoryTenantRepository();
    publisher = new InMemoryEventPublisher();
    vencer = new VencerTrialsUseCase(tenants, publisher, scopeSinCambiarContexto, () => 3);
  });

  it('O2-CA3 · DON CLAUDIO: activo, sin pagado hasta y con la prueba vieja, no se toca', async () => {
    const donClaudio = negocio({ estado: EstadoTenant.ACTIVO, trialHasta: haceDias(60), pagadoHasta: null });
    await tenants.guardar(donClaudio);

    const { vencidos } = await vencer.execute({ hoy: HOY });

    expect(vencidos).toBe(0);
    expect(donClaudio.estado.esActivo()).toBe(true);
  });

  it('O2-CA1 · la prueba vencida hace 4 días pasa a modo consulta y avisa', async () => {
    const vencida = negocio({ estado: EstadoTenant.TRIAL, trialHasta: haceDias(4) });
    await tenants.guardar(vencida);

    const { vencidos } = await vencer.execute({ hoy: HOY });

    expect(vencidos).toBe(1);
    expect(vencida.estado.esSoloLectura()).toBe(true);
    expect(publisher.nombres).toEqual(['tenant.trial-vencido']);
  });

  it('dentro de la gracia sigue vendiendo', async () => {
    const enGracia = negocio({ estado: EstadoTenant.TRIAL, trialHasta: haceDias(2) });
    await tenants.guardar(enGracia);

    expect((await vencer.execute({ hoy: HOY })).vencidos).toBe(0);
    expect(enGracia.estado.esTrial()).toBe(true);
  });

  it('activo con lo pagado vencido más SUS 30 días de gracia pasa a modo consulta (02-11-2026)', async () => {
    const atrasado = negocio({ estado: EstadoTenant.ACTIVO, trialHasta: null, pagadoHasta: haceDias(30) });
    // A los 3 días ya no se corta: lo pagado sigue vendiendo y emitiendo hasta el día 30.
    const alDia = negocio({ estado: EstadoTenant.ACTIVO, trialHasta: null, pagadoHasta: haceDias(29) });
    await tenants.guardar(atrasado);
    await tenants.guardar(alDia);

    expect((await vencer.execute({ hoy: HOY })).vencidos).toBe(1);
    expect(atrasado.estado.esSoloLectura()).toBe(true);
    expect(alDia.estado.esActivo()).toBe(true);
  });

  it('correrlo dos veces el mismo día no hace nada la segunda', async () => {
    await tenants.guardar(negocio({ estado: EstadoTenant.TRIAL, trialHasta: haceDias(10) }));

    await vencer.execute({ hoy: HOY });
    const segunda = await vencer.execute({ hoy: HOY });

    expect(segunda.vencidos).toBe(0);
  });

  it('QUIEN PAGÓ ENTRE LA LISTA Y SU TURNO no vuelve a modo consulta', async () => {
    // El barrido lee los candidatos al principio. Si un pago entra antes de que
    // le toque a ese negocio, la decisión se toma sobre lo que hay ahora.
    const vencida = negocio({ estado: EstadoTenant.TRIAL, trialHasta: haceDias(5) });
    await tenants.guardar(vencida);
    const modificar = tenants.modificarPlanConBloqueo.bind(tenants);
    jest.spyOn(tenants, 'modificarPlanConBloqueo').mockImplementation(async (id, cambio) => {
      vencida.registrarPago(Plan.INICIO, new Date(HOY.getTime() + 30 * MS_POR_DIA));
      return modificar(id, cambio);
    });

    const { vencidos } = await vencer.execute({ hoy: HOY });

    expect(vencidos).toBe(0);
    expect(vencida.estado.esActivo()).toBe(true);
  });

  // Auditoría 19-10: a los 3 días de vencido pasaba a modo consulta aunque
  // Flow siguiera reintentando el cobro de la tarjeta rebotada.
  describe('mientras la pasarela reintenta el cobro', () => {
    const conCobro = (estado: 'activa' | 'con_problemas' | 'cancelada') => ({
      consultar: () =>
        Promise.resolve({
          pasarela: 'flow' as const,
          suscripcion: { estado, periodicidad: 'mensual' as const, tarjeta: null, proximoCobro: null, mesGratisHasta: null },
        }),
    });

    it('EN PRUEBA con la tarjeta rebotada y reintentando, la gracia se alarga y no pasa a modo consulta', async () => {
      const enPrueba = negocio({ estado: EstadoTenant.TRIAL, trialHasta: haceDias(5) });
      await tenants.guardar(enPrueba);
      const conReintento = new VencerTrialsUseCase(tenants, publisher, scopeSinCambiarContexto, () => 3, conCobro('con_problemas'), () => 7);

      expect((await conReintento.execute({ hoy: HOY })).vencidos).toBe(0);
      expect(enPrueba.estado.esTrial()).toBe(true);
    });

    it('en prueba, pasada también la gracia alargada, sí pasa a modo consulta', async () => {
      const enPrueba = negocio({ estado: EstadoTenant.TRIAL, trialHasta: haceDias(11) });
      await tenants.guardar(enPrueba);
      const conReintento = new VencerTrialsUseCase(tenants, publisher, scopeSinCambiarContexto, () => 3, conCobro('con_problemas'), () => 7);

      expect((await conReintento.execute({ hoy: HOY })).vencidos).toBe(1);
    });

    it('lo pagado con la tarjeta rebotada tiene sus 30 días, sin sumar los del reintento', async () => {
      const dia29 = negocio({ estado: EstadoTenant.ACTIVO, trialHasta: null, pagadoHasta: haceDias(29) });
      const dia30 = negocio({ estado: EstadoTenant.ACTIVO, trialHasta: null, pagadoHasta: haceDias(30) });
      await tenants.guardar(dia29);
      await tenants.guardar(dia30);
      const conReintento = new VencerTrialsUseCase(tenants, publisher, scopeSinCambiarContexto, () => 3, conCobro('con_problemas'), () => 7);

      expect((await conReintento.execute({ hoy: HOY })).vencidos).toBe(1);
      expect(dia29.estado.esActivo()).toBe(true);
      expect(dia30.estado.esSoloLectura()).toBe(true);
    });

    // Re-auditoría del 19-10: en prueba, "Mi plan" anunciaba la gracia alargada
    // y el barrido aplicaba la de siempre (solo la alargaba al activo): el
    // negocio que eligió el anual y su primer cobro rebotó quedaba en modo
    // consulta días antes de la fecha que le mostraba la pantalla.
    it('EN PRUEBA, el barrido vence el día que anuncia "Mi plan", ni antes ni después', async () => {
      const enPrueba = negocio({ estado: EstadoTenant.TRIAL, trialHasta: haceDias(5) });
      await tenants.guardar(enPrueba);
      const cobro = conCobro('con_problemas');
      const miPlan = await new ConsultarMiPlanUseCase(tenants, cobro, () => 3, () => 7).execute(
        enPrueba.id.toString(),
        HOY,
      );
      const graciaHasta = new Date(miPlan.graciaHasta as string);
      const barrido = new VencerTrialsUseCase(tenants, publisher, scopeSinCambiarContexto, () => 3, cobro, () => 7);

      expect((await barrido.execute({ hoy: new Date(graciaHasta.getTime() - 60_000) })).vencidos).toBe(0);
      expect(enPrueba.estado.esTrial()).toBe(true);
      expect((await barrido.execute({ hoy: graciaHasta })).vencidos).toBe(1);
    });

    it('cancelada, en prueba, la gracia de siempre', async () => {
      const enPrueba = negocio({ estado: EstadoTenant.TRIAL, trialHasta: haceDias(5) });
      await tenants.guardar(enPrueba);
      const sinReintento = new VencerTrialsUseCase(tenants, publisher, scopeSinCambiarContexto, () => 3, conCobro('cancelada'), () => 7);

      expect((await sinReintento.execute({ hoy: HOY })).vencidos).toBe(1);
    });
  });
});
