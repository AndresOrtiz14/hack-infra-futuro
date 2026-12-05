import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { InMemoryConfiguracionTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-configuracion-tenant.repository';
import { InMemorySucursalRepository } from '../../infrastructure/persistence/in-memory/in-memory-sucursal.repository';
import { InMemoryTenantRepository } from '../../infrastructure/persistence/in-memory/in-memory-tenant.repository';
import { FaltanteFiscal, PreparacionFiscalPort } from '../../domain/ports/preparacion-fiscal.port';
import { FiscalNoEstaListoException } from '../../tenancy.exceptions';
import { RegistrarTenantUseCase } from '../tenant/registrar-tenant.use-case';
import { DefinirModulosUseCase } from './definir-modulos.use-case';
import { ActualizarModulosUseCase } from './actualizar-modulos.use-case';

/** Fiscal contesta lo que se le diga, y anota cuántas veces le preguntaron. */
class PreparacionDePrueba extends PreparacionFiscalPort {
  preguntas = 0;
  constructor(private readonly lo: FaltanteFiscal[]) {
    super();
  }
  faltantes(): Promise<FaltanteFiscal[]> {
    this.preguntas++;
    return Promise.resolve(this.lo);
  }
}

/**
 * LA EMISIÓN NO SE ENCIENDE SIN CON QUÉ EMITIR (O5-RF2).
 *
 * Encender `fiscal` sin emisor, certificado o folios dejaba cada venta fallando
 * al emitir. Estos tests fijan las dos mitades: que el encendido se valide, y
 * que el negocio que YA emite no quede preso de la validación (O5-RN2).
 */
describe('Encender la emisión al SII', () => {
  let tenants: InMemoryTenantRepository;
  let configuraciones: InMemoryConfiguracionTenantRepository;

  async function darDeAlta(): Promise<string> {
    tenants = new InMemoryTenantRepository();
    configuraciones = new InMemoryConfiguracionTenantRepository();
    const { id } = await new RegistrarTenantUseCase(
      tenants,
      configuraciones,
      new InMemorySucursalRepository(),
      { publish: jest.fn().mockResolvedValue(undefined) },
    ).execute({ nombre: 'Minimarket', subdominio: 'minimarket', rubro: 'almacen' });
    return id;
  }

  const configuracionDe = async (id: string) => {
    const configuracion = await configuraciones.buscarPorTenantId(UniqueEntityId.desde(id));
    if (configuracion === null) throw new Error('el alta no dejó configuración');
    return configuracion;
  };

  describe('PUT /configuracion/modulos', () => {
    it('sin certificado ni folios, no enciende y dice qué falta', async () => {
      const id = await darDeAlta();
      const claves = [...(await configuracionDe(id)).modulosActivos, 'fiscal'];
      const guardar = jest.spyOn(configuraciones, 'guardar');
      const definir = new DefinirModulosUseCase(configuraciones, tenants, new PreparacionDePrueba(['certificado', 'folios']));

      const intento = definir.execute({ tenantId: id, claves });

      await expect(intento).rejects.toThrow(FiscalNoEstaListoException);
      await expect(intento).rejects.toMatchObject({ faltantes: ['certificado', 'folios'] });
      expect(guardar).not.toHaveBeenCalled();
    });

    it('con todo listo, enciende', async () => {
      const id = await darDeAlta();
      const claves = [...(await configuracionDe(id)).modulosActivos, 'fiscal'];

      await new DefinirModulosUseCase(configuraciones, tenants, new PreparacionDePrueba([])).execute({ tenantId: id, claves });

      expect((await configuracionDe(id)).tieneModulo('fiscal')).toBe(true);
    });

    it('DON CLAUDIO: con fiscal ya encendido, guardar la lista no vuelve a preguntar', async () => {
      // El único cliente real emite desde antes de esta regla. Si se le venció
      // algo, eso lo avisan los vencimientos: apagarle la posibilidad de tocar
      // sus otros módulos sería dejarlo sin poder trabajar.
      const id = await darDeAlta();
      const configuracion = await configuracionDe(id);
      configuracion.definirModulosActivos([...configuracion.modulosActivos, 'fiscal']);
      await configuraciones.guardar(configuracion);
      const preparacion = new PreparacionDePrueba(['emisor', 'certificado', 'folios']);
      const claves = [...configuracion.modulosActivos.filter((clave) => clave !== 'promociones'), 'fiscal'];

      await new DefinirModulosUseCase(configuraciones, tenants, preparacion).execute({ tenantId: id, claves });

      expect(preparacion.preguntas).toBe(0);
      expect((await configuracionDe(id)).tieneModulo('fiscal')).toBe(true);
    });

    it('apagar la emisión no pregunta nada', async () => {
      const id = await darDeAlta();
      const configuracion = await configuracionDe(id);
      configuracion.definirModulosActivos([...configuracion.modulosActivos, 'fiscal']);
      await configuraciones.guardar(configuracion);
      const preparacion = new PreparacionDePrueba(['folios']);
      const claves = configuracion.modulosActivos.filter((clave) => clave !== 'fiscal');

      await new DefinirModulosUseCase(configuraciones, tenants, preparacion).execute({ tenantId: id, claves });

      expect(preparacion.preguntas).toBe(0);
      expect((await configuracionDe(id)).tieneModulo('fiscal')).toBe(false);
    });
  });

  describe('PATCH /configuracion/modulos (los flags viejos)', () => {
    it('emiteConSii: true sin estar listo no enciende', async () => {
      const id = await darDeAlta();
      const guardar = jest.spyOn(configuraciones, 'guardar');

      await expect(
        new ActualizarModulosUseCase(configuraciones, new PreparacionDePrueba(['emisor', 'certificado', 'folios'])).execute({
          tenantId: id,
          cambios: { emiteConSii: true },
        }),
      ).rejects.toMatchObject({ code: 'FISCAL_NO_ESTA_LISTO', faltantes: ['emisor', 'certificado', 'folios'] });
      expect(guardar).not.toHaveBeenCalled();
    });

    it('con fiscal ya encendido, cambiar otro flag no pregunta', async () => {
      const id = await darDeAlta();
      const configuracion = await configuracionDe(id);
      configuracion.definirModulosActivos([...configuracion.modulosActivos, 'fiscal']);
      await configuraciones.guardar(configuracion);
      const preparacion = new PreparacionDePrueba(['certificado']);

      await new ActualizarModulosUseCase(configuraciones, preparacion).execute({
        tenantId: id,
        cambios: { emiteConSii: true, usaRemitos: true },
      });

      expect(preparacion.preguntas).toBe(0);
      expect((await configuracionDe(id)).modulos).toMatchObject({ emiteConSii: true, usaRemitos: true });
    });
  });
});
