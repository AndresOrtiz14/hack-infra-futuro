/**
 * LA CONSULTA DE VEREDICTOS TOMA EL SOBRE ANTES DE PREGUNTAR, CONTRA POSTGRES.
 *
 * Hallazgo F4.11 del ciclo fiscal del 01-12: `ConsultarVeredictosPendientesUseCase`
 * leía los sobres vencidos con un SELECT pelado. Con el cron y el botón
 * "consultar veredictos" a la vez, o con dos servidores, las dos corridas
 * leían el mismo sobre, las dos le preguntaban al SII y los veredictos salían
 * repetidos en el buzón.
 *
 * Lo que en memoria no se puede probar: que dos corridas por conexiones
 * distintas, cruzándose de verdad, le preguntan al SII UNA vez por el sobre.
 * El SII es de mentira y lento a propósito; nunca el de verdad.
 */
import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppDePruebas, cerrarApp, crearAppDePruebas, limpiarTablas } from './utils/app-de-pruebas';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { DomainEvent } from '@shared/domain/domain-event';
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

const AHORA = new Date('2026-12-01T15:00:00.000Z');
const minutosAntes = (minutos: number) => new Date(AHORA.getTime() - minutos * 60_000);

/** Un SII que tarda en contestar el estado del sobre, para que las corridas se crucen. */
class SiiLento implements EmisorDtePort {
  consultasDelSobre = 0;

  async consultarEstadoSobre(): Promise<EstadoConsultaSobre> {
    this.consultasDelSobre += 1;
    await new Promise((resolver) => setTimeout(resolver, 150));
    return { codigo: 'aceptado', aceptados: 3, rechazados: 0, reparos: 0, glosa: 'Aceptado' };
  }
  consultarEstadoDte(): Promise<EstadoConsulta> {
    return Promise.reject(new Error('no aplica: el sobre viene parejo'));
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

describe('La consulta de veredictos toma el sobre (Postgres real, F4.11)', () => {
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

  /** Un sobre 'enviado' con tres boletas a bordo y la consulta vencida, guardado como lo deja el envío. */
  async function sobreEnviadoConTresBoletas(): Promise<SobreEnvio> {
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
      dte.pullDomainEvents();
      return dte;
    });
    await enElNegocio(() => sobres.guardarConDocumentos(sobre, boletas));
    return sobre;
  }

  function unaCorrida(sii: EmisorDtePort, publicados: DomainEvent[]): ConsultarVeredictosPendientesUseCase {
    return new ConsultarVeredictosPendientesUseCase(
      sobres,
      documentos,
      sii,
      {
        publish: (eventos: DomainEvent[]) => {
          publicados.push(...eventos);
          return Promise.resolve();
        },
      },
      certificados,
      { obtenerCredenciales: () => Promise.resolve({ pfx: Buffer.from('pfx'), password: 'x', rutTitular: '11111111-1' }) },
      { intervaloConsultaMin: 60, maxIntentos: 48 },
      () => AHORA,
    );
  }

  it('el cron y el botón a la vez: UNA pregunta al SII y un veredicto por boleta en el buzón', async () => {
    const sobre = await sobreEnviadoConTresBoletas();
    const sii = new SiiLento();
    const publicados: DomainEvent[] = [];

    const resueltos = await Promise.all([
      enElNegocio(() => unaCorrida(sii, publicados).execute()),
      enElNegocio(() => unaCorrida(sii, publicados).execute()),
    ]);

    expect(sii.consultasDelSobre).toBe(1);
    expect(resueltos.sort()).toEqual([0, 3]);
    expect(publicados.filter((e) => e.eventName === 'dte.aceptado')).toHaveLength(3);
    const [{ cantidad }] = await dataSource.query<Array<{ cantidad: number }>>(
      `SELECT count(*)::int AS cantidad FROM outbox_events WHERE tenant_id = $1 AND event_name = 'dte.aceptado'`,
      [entorno.tenantId],
    );
    expect(cantidad).toBe(3);
    const [fila] = await dataSource.query<Array<{ estado: string; intentos_consulta: number }>>(
      `SELECT estado, intentos_consulta FROM sobres_envio WHERE id = $1`,
      [sobre.id.toString()],
    );
    expect(fila).toEqual({ estado: 'resuelto', intentos_consulta: 1 });
  });

  it('el candado es del sobre: tomado, nadie más lo toma hasta que vence; lo de otro negocio no se toma', async () => {
    const sobre = await sobreEnviadoConTresBoletas();
    const enUnaHora = new Date(AHORA.getTime() + 60 * 60_000);

    const tomas = await Promise.all(
      Array.from({ length: 5 }, () => enElNegocio(() => sobres.reclamarParaConsulta(sobre.id, AHORA, enUnaHora))),
    );

    expect(tomas.filter((t) => t !== null)).toHaveLength(1);
    expect(tomas.find((t) => t !== null)!.proximaConsultaEn.getTime()).toBe(enUnaHora.getTime());
    // Vencido el plazo (el proceso que lo tomó murió), se vuelve a tomar.
    const despues = new Date(enUnaHora.getTime() + 1);
    expect(await enElNegocio(() => sobres.reclamarParaConsulta(sobre.id, despues, new Date(despues.getTime() + 60_000)))).not.toBeNull();
    expect(
      await TenantContext.run('00000000-0000-4000-8000-000000000002', () =>
        sobres.reclamarParaConsulta(sobre.id, new Date('2031-01-01'), new Date('2031-01-02')),
      ),
    ).toBeNull();
  });
});
