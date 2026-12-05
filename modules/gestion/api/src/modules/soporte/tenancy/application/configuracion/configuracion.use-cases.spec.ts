import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryConfiguracionTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-configuracion-tenant.repository';
import { ConfiguracionTenant } from '../../domain/entities/configuracion-tenant.entity';
import { Rubro } from '../../domain/value-objects/rubro.vo';
import { ColorHexInvalidoException, ConfiguracionTenantNoEncontradaException } from '../../tenancy.exceptions';
import { ActualizarColoresUseCase } from './actualizar-colores.use-case';
import { ConsultarConfiguracionUseCase } from './consultar-configuracion.use-case';
import { TenantRepository } from '../../domain/repositories/tenant.repository';

const TENANT = 'tenant-1';

describe('ConfiguraciónTenant · casos de uso', () => {
  let repo: InMemoryConfiguracionTenantRepository;

  beforeEach(async () => {
    repo = new InMemoryConfiguracionTenantRepository();
    await repo.guardar(ConfiguracionTenant.crear(UniqueEntityId.desde(TENANT), Rubro.BOTILLERIA));
  });

  it('actualiza colores y los refleja en la consulta', async () => {
    await new ActualizarColoresUseCase(repo).execute({
      tenantId: TENANT,
      primario: '#112233',
      secundario: '#445566',
    });
    const dto = await new ConsultarConfiguracionUseCase(repo).execute({ tenantId: TENANT });
    expect(dto).toMatchObject({ colorPrimario: '#112233', colorSecundario: '#445566' });
  });

  it('rechaza un color hex inválido', async () => {
    await expect(
      new ActualizarColoresUseCase(repo).execute({ tenantId: TENANT, primario: 'rojo', secundario: '#445566' }),
    ).rejects.toThrow(ColorHexInvalidoException);
  });

  it('lanza si el tenant no tiene configuración', async () => {
    await expect(
      new ConsultarConfiguracionUseCase(repo).execute({ tenantId: 'otro' }),
    ).resolves.toBeNull();
    await expect(
      new ActualizarColoresUseCase(repo).execute({ tenantId: 'otro', primario: '#112233', secundario: '#445566' }),
    ).rejects.toThrow(ConfiguracionTenantNoEncontradaException);
  });

  describe('los módulos que ve el menú', () => {
    /** Un negocio con ese plan: la consulta solo le pide el código. */
    const conPlan = (codigo: string | null) =>
      ({
        buscarPorId: () => Promise.resolve(codigo === null ? null : { plan: { codigo } }),
      }) as unknown as TenantRepository;

    beforeEach(async () => {
      // Lo encendido del negocio.
      const config = await repo.buscarPorTenantId(UniqueEntityId.desde(TENANT));
      config!.definirModulosActivos(['ventas', 'inventario', 'reportes', 'auditoria']);
      await repo.guardar(config!);
    });

    it('con el plan único ve en el menú todo lo que tiene encendido', async () => {
      const dto = await new ConsultarConfiguracionUseCase(repo, conPlan('inicio')).execute({ tenantId: TENANT });

      expect(dto?.modulosActivos).toEqual(expect.arrayContaining(['ventas', 'inventario', 'reportes', 'auditoria']));
    });

    it('un plan que no se conoce no ve nada en el menú, pero lo guardado no se toca', async () => {
      const raro = await new ConsultarConfiguracionUseCase(repo, conPlan('raro')).execute({ tenantId: TENANT });
      expect(raro?.modulosActivos).toEqual([]);

      const dto = await new ConsultarConfiguracionUseCase(repo, conPlan('inicio')).execute({ tenantId: TENANT });
      expect(dto?.modulosActivos).toEqual(expect.arrayContaining(['reportes', 'auditoria']));
    });

    it('sin el negocio en la tabla no se filtra nada, como antes', async () => {
      const dto = await new ConsultarConfiguracionUseCase(repo, conPlan(null)).execute({ tenantId: TENANT });
      expect(dto?.modulosActivos).toContain('reportes');
    });
  });
});
