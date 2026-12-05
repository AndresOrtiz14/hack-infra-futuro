import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryConfiguracionTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-configuracion-tenant.repository';
import { InMemorySucursalRepository } from '../../infrastructure/persistence/in-memory/in-memory-sucursal.repository';
import { InMemoryTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-tenant.repository';
import { FaltanteFiscal, PreparacionFiscalPort } from '../../domain/ports/preparacion-fiscal.port';
import { TraspasoEnCamino, TraspasosDelLocalPort } from '../ports/traspasos-del-local.port';
import { TraspasosEnCaminoAlApagarException } from '../../tenancy.exceptions';
import { RegistrarTenantUseCase } from '../tenant/registrar-tenant.use-case';
import { DefinirModulosUseCase } from './definir-modulos.use-case';
import { CambiarRubroTenantUseCase } from '../tenant/cambiar-rubro-tenant.use-case';

class FiscalListo extends PreparacionFiscalPort {
  faltantes(): Promise<FaltanteFiscal[]> {
    return Promise.resolve([]);
  }
}

/** Inventario contesta los traspasos que se le digan, y anota cuántas veces le preguntaron. */
class TraspasosDePrueba extends TraspasosDelLocalPort {
  preguntas = 0;
  constructor(private readonly numeros: number[]) {
    super();
  }
  enCamino(): Promise<TraspasoEnCamino[]> {
    return Promise.resolve([]);
  }
  enCaminoDelNegocio(): Promise<TraspasoEnCamino[]> {
    this.preguntas++;
    return Promise.resolve(this.numeros.map((numero) => ({ numero, origen: 'Centro', destino: 'Norte' })));
  }
}

/**
 * TRASPASOS NO SE APAGA CON MERCADERÍA EN CAMINO (hallazgo 3.1 del ciclo del
 * 01-12). El Centro manda 24 bebidas al Norte y, con el camión andando, el
 * dueño apaga Traspasos: las pantallas esconden lo que va en camino y las
 * bebidas no entran nunca al Norte.
 */
describe('Apagar el módulo Traspasos', () => {
  let tenants: InMemoryTenantRepository;
  let configuraciones: InMemoryConfiguracionTenantRepository;

  async function negocioConTraspasos(): Promise<string> {
    tenants = new InMemoryTenantRepository();
    configuraciones = new InMemoryConfiguracionTenantRepository();
    const { id } = await new RegistrarTenantUseCase(tenants, configuraciones, new InMemorySucursalRepository(), {
      publish: jest.fn().mockResolvedValue(undefined),
    }).execute({ nombre: 'Botillería', subdominio: 'botilleria', rubro: 'almacen' });
    const configuracion = await configuracionDe(id);
    configuracion.definirModulosActivos([...configuracion.modulosActivos, 'inventario', 'traspasos']);
    await configuraciones.guardar(configuracion);
    expect(configuracion.tieneModulo('traspasos')).toBe(true);
    return id;
  }

  const configuracionDe = async (id: string) => {
    const configuracion = await configuraciones.buscarPorTenantId(UniqueEntityId.desde(id));
    if (configuracion === null) throw new Error('el alta no dejó configuración');
    return configuracion;
  };

  const sinTraspasos = async (id: string) =>
    (await configuracionDe(id)).modulosActivos.filter((clave) => clave !== 'traspasos');

  describe('PUT /configuracion/modulos', () => {
    it('con un traspaso en camino NO se apaga: 409 que dice qué hacer, y no guarda nada', async () => {
      const id = await negocioConTraspasos();
      const claves = await sinTraspasos(id);
      const guardar = jest.spyOn(configuraciones, 'guardar');
      const definir = new DefinirModulosUseCase(configuraciones, tenants, new FiscalListo(), new TraspasosDePrueba([12]));

      const intento = definir.execute({ tenantId: id, claves });

      await expect(intento).rejects.toThrow(TraspasosEnCaminoAlApagarException);
      await expect(intento).rejects.toMatchObject({
        code: 'TRASPASOS_EN_CAMINO_AL_APAGAR',
        message:
          'Hay un traspaso en camino (N° 12 de Centro a Norte). Recíbelo o anúlalo en Stock, Traspasos, antes de apagar Traspasos.',
      });
      expect(guardar).not.toHaveBeenCalled();
    });

    it('con varios, el mensaje dice cuántos', async () => {
      const id = await negocioConTraspasos();
      const claves = await sinTraspasos(id);

      await expect(
        new DefinirModulosUseCase(configuraciones, tenants, new FiscalListo(), new TraspasosDePrueba([3, 4])).execute({
          tenantId: id,
          claves,
        }),
      ).rejects.toThrow('Hay 2 traspasos en camino (N° 3 de Centro a Norte, N° 4 de Centro a Norte). Recíbelos o anúlalos');
    });

    it('sin nada en camino se apaga', async () => {
      const id = await negocioConTraspasos();
      const claves = await sinTraspasos(id);

      await new DefinirModulosUseCase(configuraciones, tenants, new FiscalListo(), new TraspasosDePrueba([])).execute({
        tenantId: id,
        claves,
      });

      expect((await configuracionDe(id)).tieneModulo('traspasos')).toBe(false);
    });

    it('guardar la lista con Traspasos encendido no pregunta', async () => {
      const id = await negocioConTraspasos();
      const traspasos = new TraspasosDePrueba([12]);
      const claves = [...(await configuracionDe(id)).modulosActivos, 'remitos'];

      await new DefinirModulosUseCase(configuraciones, tenants, new FiscalListo(), traspasos).execute({ tenantId: id, claves });

      expect(traspasos.preguntas).toBe(0);
      expect((await configuracionDe(id)).tieneModulo('remitos')).toBe(true);
    });
  });
  /**
   * Hallazgo 4.2 del ciclo del 01-12: ningún rubro trae Traspasos encendido,
   * así que la tarjeta "Rubro del negocio" (PATCH /tenants/:id/rubro) lo
   * apagaba al reaplicar el preset, aunque se eligiera el mismo rubro.
   */
  describe('PATCH /tenants/:id/rubro', () => {
    const publisher = () => ({ publish: jest.fn().mockResolvedValue(undefined) });

    it('con un traspaso en camino, volver a elegir el mismo rubro NO apaga Traspasos: 409 y no guarda nada', async () => {
      const id = await negocioConTraspasos();
      const guardarConfiguracion = jest.spyOn(configuraciones, 'guardar');
      const guardarTenant = jest.spyOn(tenants, 'guardar');
      const eventos = publisher();

      const intento = new CambiarRubroTenantUseCase(tenants, configuraciones, eventos, new TraspasosDePrueba([12])).execute({
        tenantId: id,
        rubro: 'almacen',
      });

      await expect(intento).rejects.toThrow(TraspasosEnCaminoAlApagarException);
      await expect(intento).rejects.toMatchObject({ code: 'TRASPASOS_EN_CAMINO_AL_APAGAR' });
      expect(guardarConfiguracion).not.toHaveBeenCalled();
      expect(guardarTenant).not.toHaveBeenCalled();
      expect(eventos.publish).not.toHaveBeenCalled();
    });

    it('a otro rubro, lo mismo', async () => {
      const id = await negocioConTraspasos();
      const guardarTenant = jest.spyOn(tenants, 'guardar');

      await expect(
        new CambiarRubroTenantUseCase(tenants, configuraciones, publisher(), new TraspasosDePrueba([3, 4])).execute({
          tenantId: id,
          rubro: 'botilleria',
        }),
      ).rejects.toThrow('Hay 2 traspasos en camino');
      expect(guardarTenant).not.toHaveBeenCalled();
    });

    it('sin nada en camino cambia el rubro como siempre', async () => {
      const id = await negocioConTraspasos();

      await new CambiarRubroTenantUseCase(tenants, configuraciones, publisher(), new TraspasosDePrueba([])).execute({
        tenantId: id,
        rubro: 'botilleria',
      });

      expect((await configuracionDe(id)).rubro.codigo).toBe('botilleria');
    });

    it('con Traspasos ya apagado no pregunta', async () => {
      const id = await negocioConTraspasos();
      const configuracion = await configuracionDe(id);
      configuracion.definirModulosActivos(await sinTraspasos(id));
      await configuraciones.guardar(configuracion);
      const traspasos = new TraspasosDePrueba([12]);

      await new CambiarRubroTenantUseCase(tenants, configuraciones, publisher(), traspasos).execute({
        tenantId: id,
        rubro: 'botilleria',
      });

      expect(traspasos.preguntas).toBe(0);
    });
  });
});
