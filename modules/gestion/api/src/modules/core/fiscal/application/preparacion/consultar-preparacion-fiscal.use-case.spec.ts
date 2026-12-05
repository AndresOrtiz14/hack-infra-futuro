import { Rut } from '@shared/domain/value-objects/rut.vo';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { Caf } from '../../domain/entities/caf.entity';
import { CertificadoDigital } from '../../domain/entities/certificado-digital.entity';
import { EmisorFiscal } from '../../domain/datos-dte-origen';
import { AmbienteSii } from '../../domain/value-objects/ambiente-sii.vo';
import { ArchivoCaf } from '../../domain/value-objects/archivo-caf.vo';
import { RangoFolios } from '../../domain/value-objects/rango-folios.vo';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { InMemoryBovedaDeFirmaRepository } from '../../infrastructure/persistence/in-memory/in-memory-boveda-de-firma.repository';
import { InMemoryCafRepository } from '../../infrastructure/persistence/in-memory/in-memory-caf.repository';
import { InMemoryCertificadoRepository } from '../../infrastructure/persistence/in-memory/in-memory-certificado.repository';
import { InMemoryEmisorRepository } from '../../infrastructure/persistence/in-memory/in-memory-emisor.repository';
import { ConsultarCertificadoUseCase } from '../certificado/consultar-certificado.use-case';
import { ConsultarPreparacionFiscalUseCase } from './consultar-preparacion-fiscal.use-case';

/**
 * QUÉ LE FALTA A UN NEGOCIO PARA EMITIR (O5-RF1).
 *
 * Es la respuesta con la que la pantalla guía la puesta en marcha y con la que
 * tenancy decide si deja encender la emisión: tiene que decir la verdad sobre lo
 * que de verdad se necesita para firmar y timbrar una boleta.
 */
describe('La preparación fiscal del negocio', () => {
  const NEGOCIO = '00000000-0000-4000-8000-000000000001';
  // El CAF autorizado el 01-09 vence el 01-03 del año siguiente.
  const HOY = new Date('2026-09-15T15:00:00.000Z');

  const EMISOR: EmisorFiscal = {
    rut: '76123456-0',
    razonSocial: 'Minimarket Don Pepe SpA',
    giro: 'Almacén',
    actividadEconomica: [471100],
    direccionOrigen: 'Av. Siempre Viva 742',
    comunaOrigen: 'Santiago',
    fechaResolucion: '2026-09-01',
    numeroResolucion: 0,
    codigoSucursalSii: null,
  };

  let emisores: InMemoryEmisorRepository;
  let certificados: InMemoryCertificadoRepository;
  let boveda: InMemoryBovedaDeFirmaRepository;
  let cafs: InMemoryCafRepository;
  let consultar: ConsultarPreparacionFiscalUseCase;

  beforeEach(() => {
    emisores = new InMemoryEmisorRepository();
    certificados = new InMemoryCertificadoRepository();
    boveda = new InMemoryBovedaDeFirmaRepository();
    cafs = new InMemoryCafRepository();
    consultar = new ConsultarPreparacionFiscalUseCase(
      emisores,
      new ConsultarCertificadoUseCase(certificados, boveda),
      cafs,
    );
  });

  const enElNegocio = <T>(fn: () => Promise<T>) => TenantContext.run(NEGOCIO, fn);

  async function conCertificado(vence: string, conArchivo = true): Promise<void> {
    const certificado = CertificadoDigital.crear({
      rutContribuyente: Rut.crear('76123456-0'),
      serie: 'SERIE-1',
      notValidAfter: new Date(vence),
    });
    await enElNegocio(() => certificados.guardar(certificado));
    if (conArchivo) {
      await boveda.guardar(certificado.id.toString(), { pfx: Buffer.from('pfx'), password: 'clave' });
    }
  }

  async function conFolios(tipo: TipoDte, desde: number, hasta: number, autorizado = '2026-09-01'): Promise<void> {
    const caf = Caf.crear({
      tipoDte: tipo,
      ambiente: AmbienteSii.CERTIFICACION,
      rango: RangoFolios.crear(desde, hasta),
      archivo: ArchivoCaf.crear({ contenidoXml: '<AUTORIZACION>x</AUTORIZACION>' }),
      fechaAutorizacion: new Date(`${autorizado}T00:00:00.000Z`),
    });
    await enElNegocio(() => cafs.guardar(caf));
  }

  it('un negocio recién registrado no tiene nada, y lo dice en el orden en que se hace', async () => {
    const preparacion = await enElNegocio(() => consultar.execute(HOY));

    expect(preparacion).toEqual({
      emisorCompleto: false,
      certificado: 'falta',
      folios: {},
      listoParaEmitir: false,
      faltantes: ['emisor', 'certificado', 'folios'],
    });
  });

  it('con emisor y sin certificado: faltan el certificado y los folios (O5-CA1)', async () => {
    await enElNegocio(() => emisores.guardar(EMISOR));

    const preparacion = await enElNegocio(() => consultar.execute(HOY));

    expect(preparacion.emisorCompleto).toBe(true);
    expect(preparacion.faltantes).toEqual(['certificado', 'folios']);
  });

  it('con todo, está listo para emitir y cuenta los folios por tipo', async () => {
    await enElNegocio(() => emisores.guardar(EMISOR));
    await conCertificado('2027-09-01T00:00:00.000Z');
    await conFolios(TipoDte.BOLETA, 1, 60);
    await conFolios(TipoDte.FACTURA, 1, 20);

    const preparacion = await enElNegocio(() => consultar.execute(HOY));

    expect(preparacion).toEqual({
      emisorCompleto: true,
      certificado: 'vigente',
      folios: { 39: 60, 33: 20 },
      listoParaEmitir: true,
      faltantes: [],
    });
  });

  it('un certificado sin el archivo guardado no firma: cuenta como que falta', async () => {
    // Pasa cuando se registraron solo sus datos públicos, o la subida se cortó
    // a la mitad. Decir "vigente" ahí es decirle que puede emitir y no puede.
    await conCertificado('2027-09-01T00:00:00.000Z', false);

    expect((await enElNegocio(() => consultar.execute(HOY))).certificado).toBe('falta');
  });

  it('un certificado vencido se nombra como vencido, para que lo renueve', async () => {
    await conCertificado('2026-09-01T00:00:00.000Z');

    const preparacion = await enElNegocio(() => consultar.execute(HOY));

    expect(preparacion.certificado).toBe('vencido');
    expect(preparacion.faltantes).toContain('certificado');
  });

  it('los folios de un CAF vencido no sirven: el tipo aparece en 0 y faltan folios', async () => {
    // Autorizado en enero: venció en julio, con los 50 folios sin usar.
    await conFolios(TipoDte.BOLETA, 1, 50, '2026-01-10');

    const preparacion = await enElNegocio(() => consultar.execute(HOY));

    expect(preparacion.folios).toEqual({ 39: 0 });
    expect(preparacion.faltantes).toEqual(['emisor', 'certificado', 'folios']);
  });

  it('un emisor guardado a medias no está completo', async () => {
    await enElNegocio(() => emisores.guardar({ ...EMISOR, giro: '  ', actividadEconomica: [] }));

    expect((await enElNegocio(() => consultar.execute(HOY))).emisorCompleto).toBe(false);
  });

  /**
   * F3.2 del ciclo fiscal (01-12-2026): el emisor que quedó guardado con más
   * de 4 actividades, o con una de más de 6 cifras, no está listo. El SII le
   * rechazaría todas las facturas, notas y guías.
   */
  it.each([
    ['más de 4 actividades', [471100, 472101, 561000, 463011, 479100]],
    ['una de más de 6 cifras', [4711001]],
  ])('un emisor con %s queda pendiente y la respuesta dice por qué', async (_, actividadEconomica) => {
    await enElNegocio(() => emisores.guardar({ ...EMISOR, actividadEconomica }));

    const preparacion = await enElNegocio(() => consultar.execute(HOY));

    expect(preparacion.emisorCompleto).toBe(false);
    expect(preparacion.faltantes).toContain('emisor');
    expect(preparacion.actividadEconomicaInvalida).toBe(true);
  });

  it('con 4 actividades válidas el emisor está completo y no trae el aviso', async () => {
    await enElNegocio(() => emisores.guardar({ ...EMISOR, actividadEconomica: [471100, 472101, 561000, 463011] }));

    const preparacion = await enElNegocio(() => consultar.execute(HOY));

    expect(preparacion.emisorCompleto).toBe(true);
    expect(preparacion.actividadEconomicaInvalida).toBeUndefined();
  });

  /**
   * LA RESOLUCIÓN EN CERO NO ESTÁ LISTA PARA EMITIR DE VERDAD. Antes pasaba
   * como "datos fiscales listos" y el SII rechazaba cada documento.
   */
  describe('la resolución del SII', () => {
    const conAmbiente = (a: AmbienteSii) =>
      new ConsultarPreparacionFiscalUseCase(
        emisores,
        new ConsultarCertificadoUseCase(certificados, boveda),
        cafs,
        { actual: () => a },
      );

    it('en producción, la de pruebas (0) deja al emisor pendiente y lo dice', async () => {
      await enElNegocio(() => emisores.guardar({ ...EMISOR, fechaResolucion: '0', numeroResolucion: 0 }));

      const preparacion = await enElNegocio(() => conAmbiente(AmbienteSii.PRODUCCION).execute(HOY));

      expect(preparacion.emisorCompleto).toBe(false);
      expect(preparacion.faltantes).toContain('emisor');
      expect(preparacion.resolucionDePrueba).toBe(true);
    });

    it('en producción, con número y fecha reales, está completo', async () => {
      await enElNegocio(() => emisores.guardar({ ...EMISOR, fechaResolucion: '2014-10-21', numeroResolucion: 99 }));

      const preparacion = await enElNegocio(() => conAmbiente(AmbienteSii.PRODUCCION).execute(HOY));

      expect(preparacion.emisorCompleto).toBe(true);
      expect(preparacion.resolucionDePrueba).toBeUndefined();
    });

    it('en certificación el 0 es lo que pide el SII, y se respeta', async () => {
      await enElNegocio(() => emisores.guardar({ ...EMISOR, fechaResolucion: '0', numeroResolucion: 0 }));

      const preparacion = await enElNegocio(() => conAmbiente(AmbienteSii.CERTIFICACION).execute(HOY));

      expect(preparacion.emisorCompleto).toBe(true);
      expect(preparacion.resolucionDePrueba).toBeUndefined();
    });
  });
});
