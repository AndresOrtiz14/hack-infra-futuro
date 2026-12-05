import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { Plan } from '../value-objects/plan.vo';
import { Rubro } from '../value-objects/rubro.vo';
import { Subdominio } from '../value-objects/subdominio.vo';
import { EstadoTenant } from '../value-objects/estado-tenant.vo';
import { PagoDelPlanInvalidoException } from '../../tenancy.exceptions';
import { PagoDelPlan, ProveedorDePago, sumarMeses } from './pago-del-plan.entity';
import { Tenant } from './tenant.entity';

const AHORA = new Date('2026-09-15T15:00:00.000Z');

const pago = (cambios: Partial<Parameters<typeof PagoDelPlan.crear>[0]> = {}) =>
  PagoDelPlan.crear({
    tenantId: UniqueEntityId.crear(),
    proveedor: 'transferencia',
    referenciaExterna: 'tr-1',
    plan: Plan.PYME,
    monto: Money.desdePesos(59990),
    periodoDesde: AHORA,
    periodoHasta: new Date('2026-10-15T15:00:00.000Z'),
    registradoPor: null,
    nota: null,
    pagadoEl: AHORA,
    ...cambios,
  });

describe('PagoDelPlan', () => {
  it('nace aprobado, con la referencia y la nota sin espacios de más', () => {
    const creado = pago({ referenciaExterna: '  tr-1  ', nota: '  pagó el dueño  ' });
    expect(creado.estado).toBe('aprobado');
    expect(creado.referenciaExterna).toBe('tr-1');
    expect(creado.nota).toBe('pagó el dueño');
  });

  it('un pago de cortesía de $0 se puede anotar', () => {
    expect(pago({ monto: Money.cero() }).monto.pesos).toBe(0);
  });

  it.each([
    ['monto negativo', { monto: Money.desdePesos(-1) }],
    ['período al revés', { periodoHasta: AHORA }],
    ['sin referencia', { referenciaExterna: '' }],
    ['proveedor inventado', { proveedor: 'bitcoin' as ProveedorDePago }],
    ['nota enorme', { nota: 'x'.repeat(501) }],
  ])('rechaza %s', (_caso, cambios) => {
    expect(() => pago(cambios)).toThrow(PagoDelPlanInvalidoException);
  });
});

describe('sumarMeses', () => {
  it('conserva el día y la hora', () => {
    expect(sumarMeses(AHORA, 1).toISOString()).toBe('2026-10-15T15:00:00.000Z');
    expect(sumarMeses(AHORA, 12).toISOString()).toBe('2027-09-15T15:00:00.000Z');
  });

  it('el 31 de enero más un mes es el último de febrero, no el 3 de marzo', () => {
    expect(sumarMeses(new Date('2027-01-31T12:00:00Z'), 1).toISOString()).toBe('2027-02-28T12:00:00.000Z');
    expect(sumarMeses(new Date('2028-01-31T12:00:00Z'), 1).toISOString()).toBe('2028-02-29T12:00:00.000Z');
  });
});

describe('Tenant.registrarPago', () => {
  const nuevo = () =>
    Tenant.crear(
      {
        nombre: 'Almacén Rosa',
        subdominio: Subdominio.crear('almacen-rosa'),
        rubro: Rubro.ALMACEN,
        hostnamePrincipal: 'almacen-rosa.higestio.com',
      },
      AHORA,
    );

  it('sale de la prueba: activo, en el plan pagado, sin fecha de prueba', () => {
    const tenant = nuevo();
    tenant.registrarPago(Plan.PRO, new Date('2026-10-15T00:00:00Z'));

    expect(tenant.estado.equals(EstadoTenant.ACTIVO)).toBe(true);
    expect(tenant.plan.equals(Plan.PRO)).toBe(true);
    expect(tenant.trialHasta).toBeNull();
  });

  it('el pagado hasta nunca retrocede: un aviso viejo que llega tarde no quita días', () => {
    const tenant = nuevo();
    tenant.registrarPago(Plan.PYME, new Date('2026-11-15T00:00:00Z'));
    tenant.registrarPago(Plan.PYME, new Date('2026-10-15T00:00:00Z'));

    expect(tenant.pagadoHasta?.toISOString()).toBe('2026-11-15T00:00:00.000Z');
  });

  it('los avisos de vencimiento vuelven a empezar', () => {
    const tenant = Tenant.desdePersistencia(
      {
        nombre: 'Almacén Rosa',
        subdominio: Subdominio.crear('almacen-rosa'),
        rut: null,
        rubro: Rubro.ALMACEN,
        plan: Plan.INICIO,
        estado: EstadoTenant.TRIAL,
        trialHasta: AHORA,
        ultimoUmbralAvisado: 1,
        dominios: [],
      },
      UniqueEntityId.crear(),
    );
    tenant.registrarPago(Plan.INICIO, new Date('2026-10-15T00:00:00Z'));

    expect(tenant.ultimoUmbralAvisado).toBeNull();
  });

  it('suspendido sigue suspendido, pero al reactivarlo vuelve activo', () => {
    const tenant = nuevo();
    tenant.suspender();
    tenant.registrarPago(Plan.PYME, new Date('2026-10-15T00:00:00Z'));

    expect(tenant.estado.esSuspendido()).toBe(true);
    expect(tenant.estadoAntesDeSuspender?.esActivo()).toBe(true);
  });
});
