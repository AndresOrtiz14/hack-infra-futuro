import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { AmbienteSii } from '../../domain/value-objects/ambiente-sii.vo';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { CertificadoDigital } from '../../domain/entities/certificado-digital.entity';
import { Caf } from '../../domain/entities/caf.entity';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { Folio } from '../../domain/value-objects/folio.vo';
import { TrackId } from '../../domain/value-objects/track-id.vo';
import { RangoFolios } from '../../domain/value-objects/rango-folios.vo';
import { ArchivoCaf } from '../../domain/value-objects/archivo-caf.vo';
import {
  DocumentoParaSobre,
  EmisorDtePort,
  EstadoConsulta,
  EstadoConsultaSobre,
  ReferenciaSobre,
} from '../../domain/ports/emisor-dte.port';
import { CredencialesFirma } from '../../domain/ports/almacen-firma.port';
import { InMemoryDocumentoTributarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-documento-tributario.repository';
import { InMemorySobreEnvioRepository } from '../../infrastructure/persistence/in-memory/in-memory-sobre-envio.repository';
import { InMemoryCafRepository } from '../../infrastructure/persistence/in-memory/in-memory-caf.repository';
import { InMemoryCertificadoRepository } from '../../infrastructure/persistence/in-memory/in-memory-certificado.repository';
import {
  EnviarSobresPendientesUseCase,
  POLITICA_SOBRES_POR_DEFECTO,
} from './enviar-sobres-pendientes.use-case';
import {
  ConsultarVeredictosPendientesUseCase,
  POLITICA_CONSULTA_POR_DEFECTO,
} from './consultar-veredictos-pendientes.use-case';

const AHORA = new Date('2026-07-14T12:00:00.000Z');
const enMinutos = (min: number) => new Date(AHORA.getTime() + min * 60_000);

/**
 * El SII de mentira: recibe todo sobre y, al consultarlo, rechaza ENTERO (RSC,
 * como un error de esquema) el que lleve algún folio malo. Los demás, aceptados.
 */
class SiiQueRechazaElSobreConUnMalo implements EmisorDtePort {
  readonly foliosMalos = new Set<number>();
  readonly sobres = new Map<string, number[]>();
  readonly tamanos: number[] = [];
  private secuencia = 0;

  generarDte(dte: DocumentoTributario): Promise<string> {
    return Promise.resolve(`<xml folio="${dte.folio!.valor}"/>`);
  }

  enviarSobre(documentos: DocumentoParaSobre[]): Promise<{ trackId: TrackId }> {
    const trackId = `TRK-${++this.secuencia}`;
    this.sobres.set(
      trackId,
      documentos.map((d) => d.dte.folio!.valor),
    );
    this.tamanos.push(documentos.length);
    return Promise.resolve({ trackId: TrackId.crear(trackId) });
  }

  consultarEstadoSobre(referencia: ReferenciaSobre): Promise<EstadoConsultaSobre> {
    const folios = this.sobres.get(referencia.trackId.valor) ?? [];
    if (folios.some((f) => this.foliosMalos.has(f))) {
      return Promise.resolve({
        codigo: 'rechazado',
        estado: 'RSC',
        aceptados: 0,
        rechazados: 0,
        reparos: 0,
        glosa: 'RSC: Rechazado por error en schema',
      });
    }
    return Promise.resolve({
      codigo: 'aceptado',
      estado: 'EPR',
      aceptados: folios.length,
      rechazados: 0,
      reparos: 0,
      glosa: 'EPR',
    });
  }

  consultarEstadoDte(): Promise<EstadoConsulta> {
    return Promise.reject(new Error('no aplica: el veredicto es parejo'));
  }

  obtenerPdf(): Promise<Buffer> {
    return Promise.reject(new Error('no aplica'));
  }
}

/**
 * R2.2 del repaso fiscal (02-12): el SII rechaza ENTERO el sobre que lleva una
 * boleta mala. El lote se parte (100, 50, 25, 13) y al cuarto rechazo caían
 * las 13 que quedaban: 12 boletas buenas rechazadas, 12 ventas para reemitir
 * y 12 folios quemados. Ahora se sigue partiendo hasta que la mala viaja sola.
 */
describe('el lote que el SII rechaza entero se parte hasta aislar al malo (R2.2)', () => {
  let documentos: InMemoryDocumentoTributarioRepository;
  let sobres: InMemorySobreEnvioRepository;
  let cafs: InMemoryCafRepository;
  let certificados: InMemoryCertificadoRepository;
  let sii: SiiQueRechazaElSobreConUnMalo;
  let creadas: DocumentoTributario[];
  const publisher = { publish: jest.fn() };
  const almacenFirma = {
    obtenerCredenciales: (): Promise<CredencialesFirma> =>
      Promise.resolve({ pfx: Buffer.from('pfx'), password: 'clave', rutTitular: '11111111-1' }),
  };

  beforeEach(async () => {
    documentos = new InMemoryDocumentoTributarioRepository();
    sobres = new InMemorySobreEnvioRepository(documentos);
    cafs = new InMemoryCafRepository();
    certificados = new InMemoryCertificadoRepository();
    sii = new SiiQueRechazaElSobreConUnMalo();
    creadas = [];
    await certificados.guardar(
      CertificadoDigital.crear({
        rutContribuyente: Rut.crear('76123456-0'),
        notValidAfter: new Date('2030-01-01'),
        serie: 's',
      }),
    );
    await cafs.guardar(
      Caf.crear({
        tipoDte: TipoDte.BOLETA,
        ambiente: AmbienteSii.CERTIFICACION,
        rango: RangoFolios.crear(1, 500),
        archivo: ArchivoCaf.crear({ contenidoXml: '<CAF/>' }),
        fechaAutorizacion: enMinutos(-60 * 24),
      }),
    );
  });

  async function cienBoletas(): Promise<void> {
    for (let folio = 1; folio <= 100; folio++) {
      const dte = DocumentoTributario.crear({
        tipoDte: TipoDte.BOLETA,
        documentoOrigenId: UniqueEntityId.crear(),
        datosOrigen: {
          emisor: { rut: '76123456-0' },
        } as unknown as DocumentoTributario['datosOrigen'],
      });
      // Un milisegundo de diferencia: el orden de la cola es el de los folios.
      dte.timbrar(Folio.crear(folio), new Date(enMinutos(-45).getTime() + folio));
      await documentos.guardar(dte);
      creadas.push(dte);
    }
  }

  /** El cron de envío y el de consulta, una hora tras otra, hasta que no quede nada en camino. */
  async function correrLosCronsHastaQueSeAquiete(): Promise<void> {
    for (let hora = 0; hora < 30; hora++) {
      const minuto = hora * 61;
      await new EnviarSobresPendientesUseCase(
        documentos,
        sobres,
        cafs,
        certificados,
        almacenFirma,
        sii,
        publisher,
        POLITICA_SOBRES_POR_DEFECTO,
        () => enMinutos(minuto),
      ).execute();
      await new ConsultarVeredictosPendientesUseCase(
        sobres,
        documentos,
        sii,
        publisher,
        certificados,
        almacenFirma,
        POLITICA_CONSULTA_POR_DEFECTO,
        () => enMinutos(minuto + 11),
      ).execute();
      const enCamino =
        (await documentos.pendientesDeEnvio()).length +
        (await documentos.enviadosSinVeredicto()).length;
      if (enCamino === 0) return;
    }
  }

  async function porEstado(): Promise<Record<string, number[]>> {
    const resultado: Record<string, number[]> = {};
    for (const creada of creadas) {
      const doc = (await documentos.buscarPorId(creada.id))!;
      (resultado[doc.estado.codigo] ??= []).push(doc.folio!.valor);
    }
    for (const lista of Object.values(resultado)) lista.sort((a, b) => a - b);
    return resultado;
  }

  it('100 boletas con una mala: las 99 salen y se rechaza solo la mala', async () => {
    await cienBoletas();
    sii.foliosMalos.add(75);

    await correrLosCronsHastaQueSeAquiete();

    const estados = await porEstado();
    expect(estados.rechazado).toEqual([75]);
    expect(estados.aceptado).toHaveLength(99);
    expect(estados.timbrado).toBeUndefined();
    expect(estados.enviado).toBeUndefined();
    // La mala terminó viajando sola: ese fue el rechazo que la dio por mala.
    expect(sii.tamanos[sii.tamanos.length - 1]).toBe(1);
  });

  it('con dos malas, una en cada mitad, también se aíslan: no se parte igual para siempre', async () => {
    await cienBoletas();
    sii.foliosMalos.add(10);
    sii.foliosMalos.add(90);

    await correrLosCronsHastaQueSeAquiete();

    const estados = await porEstado();
    expect(estados.rechazado).toEqual([10, 90]);
    expect(estados.aceptado).toHaveLength(98);
    expect(estados.timbrado).toBeUndefined();
  });

  it('si todas están malas (la firma del sobre), terminan rechazadas igual: el ciclo no queda dando vueltas', async () => {
    await cienBoletas();
    for (let folio = 1; folio <= 100; folio++) sii.foliosMalos.add(folio);

    await correrLosCronsHastaQueSeAquiete();

    const estados = await porEstado();
    expect(estados.rechazado).toHaveLength(100);
    expect(estados.timbrado).toBeUndefined();
    expect(estados.enviado).toBeUndefined();
  });
});
