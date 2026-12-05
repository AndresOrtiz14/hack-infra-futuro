import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Tenant } from '../../../domain/entities/tenant.entity';
import { CodigoInvitacion } from '../../../domain/entities/codigo-invitacion.entity';
import { Subdominio } from '../../../domain/value-objects/subdominio.vo';
import { Rubro } from '../../../domain/value-objects/rubro.vo';
import { InMemoryTenantRepository } from './in-memory-tenant.repository';
import { InMemoryCodigoInvitacionRepository } from './in-memory-codigo-invitacion.repository';

const tenant = (subdominio: string, hoy: Date) =>
  Tenant.crear(
    {
      nombre: 'T',
      subdominio: Subdominio.crear(subdominio),
      rubro: Rubro.ALMACEN,
      hostnamePrincipal: `${subdominio}.higestio.com`,
    },
    hoy,
  );

describe('InMemoryTenantRepository', () => {
  let repo: InMemoryTenantRepository;

  beforeEach(() => {
    repo = new InMemoryTenantRepository();
  });

  it('existeSubdominio / buscarPorSubdominio', async () => {
    await repo.guardar(tenant('almacen-uno', new Date('2026-01-01')));
    expect(await repo.existeSubdominio(Subdominio.crear('almacen-uno'))).toBe(true);
    expect(await repo.existeSubdominio(Subdominio.crear('otro'))).toBe(false);
  });

  it('buscarConVencimientoAntesDe solo trae las pruebas que vencen antes del límite', async () => {
    await repo.guardar(tenant('tenant-uno', new Date('2026-01-01'))); // trial arranca 2026-01-01
    expect(await repo.buscarConVencimientoAntesDe(new Date('2026-01-02'))).toHaveLength(0);
    expect(await repo.buscarConVencimientoAntesDe(new Date('2030-01-01'))).toHaveLength(1);
  });

  it('un activo sin pagado hasta no es candidato nunca (D6)', async () => {
    const activo = tenant('tenant-dos', new Date('2026-01-01'));
    activo.activarPlan(activo.plan);
    await repo.guardar(activo);
    expect(await repo.buscarConVencimientoAntesDe(new Date('2099-01-01'))).toHaveLength(0);
  });
});

describe('InMemoryCodigoInvitacionRepository', () => {
  it('buscarPorCodigo encuentra por texto del código', async () => {
    const repo = new InMemoryCodigoInvitacionRepository();
    await repo.guardar(CodigoInvitacion.crear({ codigo: 'PROMO', usosMaximos: 5 }));
    expect((await repo.buscarPorCodigo('PROMO'))?.usosMaximos).toBe(5);
    expect(await repo.buscarPorCodigo('NADA')).toBeNull();
  });
});
