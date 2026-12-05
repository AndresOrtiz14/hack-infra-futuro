import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { SobreEnvio } from '../../domain/entities/sobre-envio.entity';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { Folio } from '../../domain/value-objects/folio.vo';
import { TrackId } from '../../domain/value-objects/track-id.vo';
import { InMemoryDocumentoTributarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-documento-tributario.repository';
import { InMemorySobreEnvioRepository } from '../../infrastructure/persistence/in-memory/in-memory-sobre-envio.repository';
import { NumeroDeSeguimientoRequeridoException, TransicionSobreInvalidaException } from '../../fiscal.exceptions';
import { ResolverSobreEnDudaUseCase } from './resolver-sobre-en-duda.use-case';

const AHORA = new Date('2026-12-03T15:00:00.000Z');
const minutosDespues = (min: number) => new Date(AHORA.getTime() + min * 60_000);

/**
 * F5.5 del ciclo fiscal (02-12): con 106 (el firmante no tiene permiso) o VOF
 * el SII no procesó el envío. El sobre quedaba 'sin_respuesta' con esa glosa,
 * sus boletas "enviado" para siempre, "Volver a consultar" traía lo mismo y
 * "Revisar con el SII" exigía un sobre 'enviando'.
 */
describe('el envío en revisión tiene salida (F5.5)', () => {
  let documentos: InMemoryDocumentoTributarioRepository;
  let sobres: InMemorySobreEnvioRepository;
  let publisher: { publish: jest.Mock };

  beforeEach(() => {
    documentos = new InMemoryDocumentoTributarioRepository();
    sobres = new InMemorySobreEnvioRepository(documentos);
    publisher = { publish: jest.fn() };
  });

  const crearUseCase = () => new ResolverSobreEnDudaUseCase(sobres, documentos, publisher, () => AHORA);

  /** Un sobre de boletas que el SII dejó en revisión (o sin decir nada, si `glosa` es null). */
  async function sobreEnRevision(
    cantidad: number,
    glosa: string | null = '106: el RUT que firma no tiene permiso de envío por esta empresa',
    rechazosPrevios = 0,
  ): Promise<{ sobre: SobreEnvio; dtes: DocumentoTributario[] }> {
    const sobre = SobreEnvio.crear({
      tipoSobre: 'boleta',
      rutEmisor: '76123456-0',
      cantidadDocumentos: cantidad,
      enviadoEn: minutosDespues(-120),
      primeraConsultaEn: minutosDespues(-110),
    });
    const trackId = TrackId.crear('TRK-106');
    sobre.registrarEnvio(trackId);
    const dtes: DocumentoTributario[] = [];
    for (let folio = 1; folio <= cantidad; folio++) {
      const dte = DocumentoTributario.crear({
        tipoDte: TipoDte.BOLETA,
        documentoOrigenId: UniqueEntityId.crear(),
        datosOrigen: {
          emisor: { rut: '76123456-0' },
        } as unknown as DocumentoTributario['datosOrigen'],
      });
      dte.timbrar(Folio.crear(folio), minutosDespues(-150));
      dte.registrarXmlFirmado(`<xml folio="${folio}"/>`);
      for (let vuelta = 0; vuelta < rechazosPrevios; vuelta++) {
        dte.marcarEnviado(TrackId.crear(`TRK-antes-${vuelta}`), sobre.id);
        dte.volverALaCola();
      }
      dte.marcarEnviado(trackId, sobre.id);
      dtes.push(dte);
    }
    sobre.agotarReintentos(glosa ?? undefined);
    await sobres.guardarConDocumentos(sobre, dtes);
    return { sobre, dtes };
  }

  it('"no llegó": las boletas vuelven a la cola con su mismo folio y su XML, y el sobre queda como rastro', async () => {
    const { sobre, dtes } = await sobreEnRevision(3);

    const resultado = await crearUseCase().resolver(sobre.id.toString(), { llego: false });

    expect(resultado).toMatchObject({ aLaCola: 3, rechazados: 0 });
    for (const dte of dtes) {
      const guardado = (await documentos.buscarPorId(dte.id))!;
      expect(guardado.estado.codigo).toBe('timbrado');
      expect(guardado.folio!.valor).toBe(dte.folio!.valor);
      expect(guardado.xmlFirmado).toBe(dte.xmlFirmado);
      expect(guardado.sobreId).toBeNull();
      expect(guardado.trackId).toBeNull();
    }
    const rastro = (await sobres.buscarPorId(sobre.id))!;
    expect(rastro.estado).toBe('fallido');
    expect(rastro.glosa).toMatch(/106/);
    expect(publisher.publish).not.toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ eventName: 'dte.rechazado' })]),
    );
  });

  it('"no llegó" espera como un rechazo del sobre entero: el envío no las toma antes de un minuto', async () => {
    const { sobre } = await sobreEnRevision(2);

    await crearUseCase().resolver(sobre.id.toString(), { llego: false });

    expect(await documentos.reclamarPendientesDeEnvio(AHORA)).toHaveLength(0);
    expect(await documentos.reclamarPendientesDeEnvio(minutosDespues(1))).toHaveLength(2);
  });

  it('con el tope de vueltas ya cumplido, "no llegó" las rechaza: ese es el aviso', async () => {
    const { sobre, dtes } = await sobreEnRevision(1, 'VOF: el SII no encontró el archivo del envío', 3);

    const resultado = await crearUseCase().resolver(sobre.id.toString(), { llego: false });

    expect(resultado).toMatchObject({ aLaCola: 0, rechazados: 1 });
    expect((await documentos.buscarPorId(dtes[0].id))!.estado.codigo).toBe('rechazado');
    expect(publisher.publish).toHaveBeenCalledWith([expect.objectContaining({ eventName: 'dte.rechazado' })]);
  });

  it('"llegó": se vuelve a consultar, sin pedir el número de seguimiento (ya tiene el suyo)', async () => {
    const { sobre, dtes } = await sobreEnRevision(2);

    const resultado = await crearUseCase().resolver(sobre.id.toString(), { llego: true });

    const reabierto = (await sobres.buscarPorId(sobre.id))!;
    expect(resultado).toMatchObject({ aLaCola: 0, rechazados: 0 });
    expect(reabierto.estado).toBe('enviado');
    expect(reabierto.trackId!.valor).toBe('TRK-106');
    expect(reabierto.proximaConsultaEn.getTime()).toBe(AHORA.getTime());
    expect((await documentos.buscarPorId(dtes[0].id))!.estado.codigo).toBe('enviado');
  });

  it('un sobre que agotó las consultas sin que el SII dijera nada NO se da por no recibido', async () => {
    const { sobre, dtes } = await sobreEnRevision(1, null);

    await expect(crearUseCase().resolver(sobre.id.toString(), { llego: false })).rejects.toBeInstanceOf(
      TransicionSobreInvalidaException,
    );
    expect((await documentos.buscarPorId(dtes[0].id))!.estado.codigo).toBe('enviado');
    expect((await sobres.buscarPorId(sobre.id))!.estado).toBe('sin_respuesta');
  });

  it('un sobre "enviando" sigue pidiendo el número de seguimiento para darlo por recibido', async () => {
    const sobre = SobreEnvio.crear({
      tipoSobre: 'boleta',
      rutEmisor: '76123456-0',
      cantidadDocumentos: 0,
      enviadoEn: AHORA,
      primeraConsultaEn: AHORA,
    });
    await sobres.guardarConDocumentos(sobre, []);

    await expect(crearUseCase().resolver(sobre.id.toString(), { llego: true })).rejects.toBeInstanceOf(
      NumeroDeSeguimientoRequeridoException,
    );
  });
});
