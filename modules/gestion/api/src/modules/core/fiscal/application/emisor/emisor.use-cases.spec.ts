import { TenantContext } from '@shared/infrastructure/tenant-context';
import { InMemoryEmisorRepository } from '../../infrastructure/persistence/in-memory/in-memory-emisor.repository';
import { EmisorTenantAdapter } from '../../infrastructure/sii/emisor-tenant.adapter';
import { DatosEmisorPort } from '../../domain/ports/datos-emisor.port';
import { EmisorFiscal } from '../../domain/datos-dte-origen';
import { ConsultarEmisorUseCase } from './consultar-emisor.use-case';
import { GuardarEmisorUseCase, GuardarEmisorInput } from './guardar-emisor.use-case';
import { AmbienteSii } from '../../domain/value-objects/ambiente-sii.vo';
import { AmbienteDeEmisionPort } from '../../domain/ports/ambiente-de-emision.port';
import { EmisionDelNegocioPort } from '../../domain/ports/emision-del-negocio.port';

const TENANT = '00000000-0000-4000-8000-000000000001';
const OTRO_TENANT = '00000000-0000-4000-8000-000000000002';

/** RUT con dígito verificador correcto (módulo 11): 76123456 → 0. */
const RUT_VALIDO = '76123456-0';

function inputValido(over: Partial<GuardarEmisorInput> = {}): GuardarEmisorInput {
  return {
    rut: RUT_VALIDO,
    razonSocial: 'Botillería Los Robles SpA',
    giro: 'Venta al por menor de bebidas',
    actividadEconomica: [471100],
    direccionOrigen: 'Av Providencia 1234',
    comunaOrigen: 'Providencia',
    fechaResolucion: '0',
    numeroResolucion: 80,
    
    ...over,
  };
}

function correrEnTenant<T>(tenantId: string, fn: () => Promise<T>): Promise<T> {
  return TenantContext.run(tenantId, fn);
}

describe('Emisor fiscal por tenant (§9.2)', () => {
  let repo: InMemoryEmisorRepository;
  let guardar: GuardarEmisorUseCase;
  let consultar: ConsultarEmisorUseCase;

  beforeEach(() => {
    repo = new InMemoryEmisorRepository();
    guardar = new GuardarEmisorUseCase(repo);
    consultar = new ConsultarEmisorUseCase(repo);
  });

  it('guarda y devuelve los datos del tenant activo', async () => {
    await correrEnTenant(TENANT, async () => {
      await guardar.execute(inputValido());
      const emisor = await consultar.execute();
      expect(emisor).toMatchObject({
        razonSocial: 'Botillería Los Robles SpA',
        comunaOrigen: 'Providencia',
        numeroResolucion: 80,
        codigoSucursalSii: null,
      });
    });
  });

  it('guarda el RUT sin puntos: viaja tal cual al payload del SII', async () => {
    await correrEnTenant(TENANT, async () => {
      await guardar.execute(inputValido({ rut: '76.123.456-0' }));
      expect((await consultar.execute())!.rut).toBe('76123456-0');
    });
  });

  it('rechaza un RUT con dígito verificador incorrecto', async () => {
    await correrEnTenant(TENANT, async () => {
      // El RUT de prueba "de toda la vida" (76123456-7) tiene el DV mal: el SII
      // rechaza el sobre entero, mucho después de emitir.
      await expect(guardar.execute(inputValido({ rut: '76123456-7' }))).rejects.toThrow();
      expect(await consultar.execute()).toBeNull();
    });
  });

  it('rechaza campos obligatorios vacíos y actividad económica vacía', async () => {
    await correrEnTenant(TENANT, async () => {
      await expect(guardar.execute(inputValido({ razonSocial: '  ' }))).rejects.toThrow();
      await expect(guardar.execute(inputValido({ actividadEconomica: [] }))).rejects.toThrow();
    });
  });

  /**
   * F3.2 del ciclo fiscal (01-12-2026): `Acteco` va en cada factura, nota y
   * guía, el SII acepta hasta 4 y de hasta 6 cifras. Con más, las rechaza todas.
   */
  it('rechaza más de 4 actividades económicas, o una de más de 6 cifras, diciendo que elija las principales', async () => {
    await correrEnTenant(TENANT, async () => {
      await expect(
        guardar.execute(inputValido({ actividadEconomica: [471100, 472101, 561000, 463011, 479100] })),
      ).rejects.toThrow(/hasta 4 códigos de actividad económica.*elige los 4 principales/);
      await expect(guardar.execute(inputValido({ actividadEconomica: [4711001] }))).rejects.toThrow(/de 1 a 6 cifras/);
      expect(await consultar.execute()).toBeNull();

      await expect(
        guardar.execute(inputValido({ actividadEconomica: [471100, 472101, 561000, 999999] })),
      ).resolves.toBeUndefined();
    });
  });

  it("acepta '0' de certificación pero rechaza una fecha de resolución con otro formato", async () => {
    await correrEnTenant(TENANT, async () => {
      await expect(guardar.execute(inputValido({ fechaResolucion: '0' }))).resolves.toBeUndefined();
      await expect(guardar.execute(inputValido({ fechaResolucion: '15-01-2026' }))).rejects.toThrow();
      await expect(guardar.execute(inputValido({ fechaResolucion: '2026-01-15' }))).resolves.toBeUndefined();
    });
  });

  /**
   * LA RESOLUCIÓN EN CERO ES LA DE PRUEBAS. Emitiendo de verdad, con 0 el SII
   * rechaza cada documento. Al que se está certificando no se le frena el
   * guardado (el SII usa 0 ahí): lo frena la preparación al encender.
   */
  describe('la resolución en producción', () => {
    const ambiente = (a: AmbienteSii): AmbienteDeEmisionPort => ({ actual: () => a });
    const emision = (encendida: boolean): EmisionDelNegocioPort => ({
      estaEncendida: () => Promise.resolve(encendida),
    });

    it('el negocio que ya emite de verdad no puede dejarla en 0', async () => {
      const enProduccion = new GuardarEmisorUseCase(repo, ambiente(AmbienteSii.PRODUCCION), emision(true));
      await correrEnTenant(TENANT, async () => {
        await expect(
          enProduccion.execute(inputValido({ fechaResolucion: '0', numeroResolucion: 0 })),
        ).rejects.toThrow('la resolución en 0 es solo para pruebas');
        await expect(
          enProduccion.execute(inputValido({ fechaResolucion: '2014-10-21', numeroResolucion: 0 })),
        ).rejects.toThrow('carta de autorización');
        await expect(
          enProduccion.execute(inputValido({ fechaResolucion: '0', numeroResolucion: 99 })),
        ).rejects.toThrow();
        await expect(
          enProduccion.execute(inputValido({ fechaResolucion: '2014-10-21', numeroResolucion: 99 })),
        ).resolves.toBeUndefined();
      });
    });

    it('en certificación, o mientras no enciende la emisión, el 0 se respeta', async () => {
      const certificando = new GuardarEmisorUseCase(repo, ambiente(AmbienteSii.CERTIFICACION), emision(true));
      const sinEncender = new GuardarEmisorUseCase(repo, ambiente(AmbienteSii.PRODUCCION), emision(false));
      await correrEnTenant(TENANT, async () => {
        const cero = inputValido({ fechaResolucion: '0', numeroResolucion: 0 });
        await expect(certificando.execute(cero)).resolves.toBeUndefined();
        await expect(sinEncender.execute(cero)).resolves.toBeUndefined();
      });
    });
  });

  it('cada tenant ve solo su emisor', async () => {
    await correrEnTenant(TENANT, () => guardar.execute(inputValido()));
    await correrEnTenant(OTRO_TENANT, async () => {
      expect(await consultar.execute()).toBeNull();
      await guardar.execute(inputValido({ razonSocial: 'Otra Empresa Ltda' }));
    });
    await correrEnTenant(TENANT, async () => {
      expect((await consultar.execute())!.razonSocial).toBe('Botillería Los Robles SpA');
    });
  });

  describe('EmisorTenantAdapter (el camino de emisión)', () => {
    const DEL_ENV: EmisorFiscal = {
      rut: '99999999-9',
      razonSocial: 'Emisor del servidor',
      giro: 'Giro del env',
      actividadEconomica: [111111],
      direccionOrigen: 'Dirección del env',
      comunaOrigen: 'Comuna del env',
      fechaResolucion: '0',
      numeroResolucion: 0,
      codigoSucursalSii: null,
    };
    const fallback: DatosEmisorPort = { obtenerEmisor: async () => DEL_ENV };

    it('usa el emisor del tenant cuando lo tiene cargado', async () => {
      const adapter = new EmisorTenantAdapter(repo, fallback);
      await correrEnTenant(TENANT, async () => {
        await guardar.execute(inputValido());
        expect((await adapter.obtenerEmisor()).razonSocial).toBe('Botillería Los Robles SpA');
      });
    });

    it('cae al emisor del entorno mientras el tenant no cargó los suyos', async () => {
      const adapter = new EmisorTenantAdapter(repo, fallback);
      await correrEnTenant(TENANT, async () => {
        expect((await adapter.obtenerEmisor()).razonSocial).toBe('Emisor del servidor');
      });
    });
  });
});
