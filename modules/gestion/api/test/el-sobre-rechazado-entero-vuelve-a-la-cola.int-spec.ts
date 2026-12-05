/**
 * EL SOBRE QUE EL SII RECHAZA ENTERO VUELVE A LA COLA, CON ESPERA, CONTRA POSTGRES.
 *
 * Hallazgos F4.5 y F4.7 del ciclo fiscal del 01-12. Si el SII rechaza el sobre
 * entero (RSC, RCT o RFR) no registró ningún documento: las boletas vuelven a
 * la cola con su mismo folio y su XML, suman un intento y no se toman antes de
 * la espera. Lo que en memoria no se prueba: que la columna nueva se guarda y
 * se lee, y que la espera es la marca del reclamo que respeta el SQL del
 * armador de sobres. El SII es de mentira; nunca el de verdad.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ConsultarVeredictosPendientesUseCase } from '@modules/fiscal/application/dte/consultar-veredictos-pendientes.use-case';
import { SobreEnvioRepository } from '@modules/fiscal/domain/repositories/sobre-envio.repository';
import { DocumentoTributarioRepository } from '@modules/fiscal/domain/repositories/documento-tributario.repository';
import { SobreEnvio } from '@modules/fiscal/domain/entities/sobre-envio.entity';
import { DocumentoTributario } from '@modules/fiscal/domain/entities/documento-tributario.entity';
import { CertificadoDigital } from '@modules/fiscal/domain/entities/certificado-digital.entity';
import { InMemoryCertificadoRepository } from '@modules/fiscal/infrastructure/persistence/in-memory/in-memory-certificado.repository';
import { EmisorDtePort, EstadoConsulta, EstadoConsultaSobre } from '@modules/fiscal/domain/ports/emisor-dte.port';
import { TipoDte } from '@modules/fiscal/domain/value-objects/tipo-dte.vo';
import { Folio } from '@modules/fiscal/domain/value-objects/folio.vo';
import { TrackId } from '@modules/fiscal/domain/value-objects/track-id.vo';
import { DatosDteOrigen } from '@modules/fiscal/domain/datos-dte-origen';

const AHORA = new Date('2026-12-02T15:00:00.000Z');
const minutosAntes = (minutos: number) => new Date(AHORA.getTime() - minutos * 60_000);

/** Un SII que rechaza el sobre entero por la firma. */
class SiiQueRechazaLaFirma implements EmisorDtePort {
  consultarEstadoSobre(): Promise<EstadoConsultaSobre> {
    return Promise.resolve({ codigo: 'rechazado', aceptados: 0, rechazados: 0, reparos: 0, glosa: 'RFR', estado: 'RFR' });
  }
  consultarEstadoDte(): Promise<EstadoConsulta> {
    return Promise.reject(new Error('no aplica'));
  }
  generarDte(): Promise<string> {
    return Promise.reject(new Error('no aplica'));
  }
  enviarSobre(): Promise<{ trackId: TrackId }> {
    return Promise.reject(new Error('no aplica'));
  }
  obtenerPdf(): Promise<Buffer> {
    return Promise.reject(new Error('no aplica'));
  }
}

describe('El sobre rechazado entero vuelve a la cola (Postgres real, F4.5 y F4.7)', () => {
  let app: INestApplication;
  let entorno: AppDePruebas;
  let dataSource: DataSource;
  let sobres: SobreEnvioRepository;
  let documentos: DocumentoTributarioRepository;
  let certificados: InMemoryCertificadoRepository;

  const enElNegocio = <T>(accion: () => Promise<T>): Promise<T> => TenantContext.run(entorno.tenantId, accion);

  beforeAll(async () => {
    entorno = await crearAppDePruebas();
    app = entorno.app;
    dataSource = app.get(DataSource);
    sobres = app.get(SobreEnvioRepository, { strict: false });
    documentos = app.get(DocumentoTributarioRepository, { strict: false });
  });

  beforeEach(async () => {
    await limpiarTablas(app, ['sobres_envio', 'documentos_tributarios', 'outbox_events']);
    certificados = new InMemoryCertificadoRepository();
    await enElNegocio(() =>
      certificados.guardar(
        CertificadoDigital.crear({
          rutContribuyente: Rut.crear('76123456-0'),
          serie: 'SERIE-INT',
          notValidAfter: new Date('2030-01-01T00:00:00.000Z'),
        }),
      ),
    );
  });

  afterAll(async () => {
    await cerrarApp(app);
  });

  it('las boletas vuelven timbradas, con su folio, un intento más y sin que el armador las tome antes de un minuto', async () => {
    const trackId = TrackId.crear('987654321');
    const sobre = SobreEnvio.crear({
      tipoSobre: 'boleta',
      rutEmisor: '76123456-0',
      cantidadDocumentos: 3,
      enviadoEn: minutosAntes(30),
      primeraConsultaEn: minutosAntes(1),
    });
    sobre.registrarEnvio(trackId);
    const boletas = [1, 2, 3].map((folio) => {
      const dte = DocumentoTributario.crear({
        tipoDte: TipoDte.BOLETA,
        documentoOrigenId: UniqueEntityId.crear(),
        datosOrigen: { emisor: { rut: '76123456-0' } } as unknown as DatosDteOrigen,
      });
      dte.timbrar(Folio.crear(folio), minutosAntes(45));
      dte.registrarXmlFirmado('<DTE/>');
      dte.marcarEnviado(trackId, sobre.id);
      return dte;
    });
    await enElNegocio(() => sobres.guardarConDocumentos(sobre, boletas));

    await enElNegocio(() =>
      new ConsultarVeredictosPendientesUseCase(
        sobres,
        documentos,
        new SiiQueRechazaLaFirma(),
        { publish: () => Promise.resolve() },
        certificados,
        { obtenerCredenciales: () => Promise.resolve({ pfx: Buffer.from('pfx'), password: 'x', rutTitular: '11111111-1' }) },
        { intervaloConsultaMin: 60, maxIntentos: 48 },
        () => AHORA,
      ).execute(),
    );

    const filas = await dataSource.query<
      Array<{ folio: number; estado: string; sobre_id: string | null; track_id: string | null; xml_firmado: string; intentos_de_subida: number; rechazos_del_sobre_entero: number }>
    >(
      `SELECT folio, estado, sobre_id, track_id, xml_firmado, intentos_de_subida, rechazos_del_sobre_entero
         FROM documentos_tributarios WHERE tenant_id = $1 ORDER BY folio`,
      [entorno.tenantId],
    );
    expect(filas).toEqual(
      [1, 2, 3].map((folio) => ({
        folio,
        estado: 'timbrado',
        sobre_id: null,
        track_id: null,
        xml_firmado: '<DTE/>',
        intentos_de_subida: 1,
        // R1.4 del repaso fiscal: el tope del sobre entero se cuenta aparte.
        rechazos_del_sobre_entero: 1,
      })),
    );
    const leidas = await enElNegocio(() => documentos.porSobre(sobre.id));
    expect(leidas).toEqual([]);

    expect(await enElNegocio(() => documentos.reclamarPendientesDeEnvio(AHORA, { soloBoletas: true }))).toHaveLength(0);
    const tomadas = await enElNegocio(() =>
      documentos.reclamarPendientesDeEnvio(new Date(AHORA.getTime() + 60_000), { soloBoletas: true }),
    );
    expect(tomadas.map((d) => [d.folio!.valor, d.intentosDeSubida, d.rechazosDelSobreEntero]).sort()).toEqual([
      [1, 1, 1],
      [2, 1, 1],
      [3, 1, 1],
    ]);
  });
});
