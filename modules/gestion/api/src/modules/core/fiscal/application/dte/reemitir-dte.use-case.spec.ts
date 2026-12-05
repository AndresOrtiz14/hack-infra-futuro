import { ReemitirDteUseCase } from './reemitir-dte.use-case';
import { DteAceptadoNoSeReemiteException } from '../../fiscal.exceptions';
import { InMemoryDocumentoTributarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-documento-tributario.repository';
import { InMemoryCafRepository } from '../../infrastructure/persistence/in-memory/in-memory-caf.repository';
import { InMemoryFolioAnuladoRepository } from '../../infrastructure/persistence/in-memory/in-memory-folio-anulado.repository';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { Caf } from '../../domain/entities/caf.entity';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { Folio } from '../../domain/value-objects/folio.vo';
import { TrackId } from '../../domain/value-objects/track-id.vo';
import { EstadoDte } from '../../domain/value-objects/estado-dte.vo';
import { AmbienteSii } from '../../domain/value-objects/ambiente-sii.vo';
import { RangoFolios } from '../../domain/value-objects/rango-folios.vo';
import { ArchivoCaf } from '../../domain/value-objects/archivo-caf.vo';
import { SinCafVigenteException, TransicionDteInvalidaException } from '../../fiscal.exceptions';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { diaChileno } from '@shared/domain/dia-chileno';
import { EmisorFiscal } from '../../domain/datos-dte-origen';

const AHORA = new Date('2026-08-14T15:00:00Z');

describe('ReemitirDteUseCase — saltar folio y reemitir (6.3)', () => {
  let documentos: InMemoryDocumentoTributarioRepository;
  let cafs: InMemoryCafRepository;
  let anulados: InMemoryFolioAnuladoRepository;
  const publisher = { publish: jest.fn() };

  beforeEach(() => {
    documentos = new InMemoryDocumentoTributarioRepository();
    cafs = new InMemoryCafRepository();
    anulados = new InMemoryFolioAnuladoRepository();
    documentos.usarCafs(cafs);
    documentos.usarFoliosAnulados(anulados);
    publisher.publish.mockClear();
  });

  /** Con `emisorDeHoy`, el negocio como está hoy (ver "con los datos del negocio de hoy"). */
  function useCase(emisorDeHoy?: EmisorFiscal): ReemitirDteUseCase {
    const emisor = emisorDeHoy && { obtenerEmisor: () => Promise.resolve(emisorDeHoy) };
    return new ReemitirDteUseCase(documentos, publisher as any, () => AHORA, emisor);
  }

  async function sembrarCaf(desde = 10, hasta = 20): Promise<void> {
    await cafs.guardar(
      Caf.crear({
        tipoDte: TipoDte.BOLETA,
        ambiente: AmbienteSii.CERTIFICACION,
        rango: RangoFolios.crear(desde, hasta),
        archivo: ArchivoCaf.crear({ contenidoXml: '<CAF/>' }),
        fechaAutorizacion: new Date('2026-08-01T00:00:00Z'),
      }),
    );
  }

  /** Un DTE que ya recorrió el ciclo entero y el SII lo rechazó, con folio 1. */
  async function boletaRechazada(emisor?: EmisorFiscal): Promise<DocumentoTributario> {
    const dte = DocumentoTributario.crear({
      tipoDte: TipoDte.BOLETA,
      documentoOrigenId: UniqueEntityId.crear(),
      datosOrigen: { emisor: emisor ?? { rut: '76123456-0' } } as any,
    });
    dte.timbrar(Folio.crear(1), new Date('2026-08-14T12:00:00Z'));
    dte.registrarXmlFirmado('<DTE>viejo</DTE>');
    dte.marcarEnviado(TrackId.crear('123456789012345'), UniqueEntityId.crear());
    dte.resolver(EstadoDte.RECHAZADO, 'firma inválida');
    dte.pullDomainEvents();
    await documentos.guardar(dte);
    return dte;
  }

  /** Una boleta con folio 1 que salió en un sobre y espera el veredicto. */
  async function boletaEnviada(): Promise<DocumentoTributario> {
    const dte = DocumentoTributario.crear({
      tipoDte: TipoDte.BOLETA,
      documentoOrigenId: UniqueEntityId.crear(),
      datosOrigen: { emisor: { rut: '76123456-0' } } as never,
    });
    dte.timbrar(Folio.crear(1), new Date('2026-08-14T12:00:00Z'));
    dte.registrarXmlFirmado('<DTE>viejo</DTE>');
    dte.marcarEnviado(TrackId.crear('123456789012345'), UniqueEntityId.crear());
    dte.pullDomainEvents();
    await documentos.guardar(dte);
    return dte;
  }

  it('el documento vuelve a timbrado con folio nuevo, limpio de XML, track y sobre', async () => {
    await sembrarCaf();
    const dte = await boletaRechazada();

    const resultado = await useCase().execute(dte.id.toString());

    expect(resultado).toEqual({
      dteId: dte.id.toString(),
      folioNuevo: 10,
      folioAnulado: 1,
      estado: 'timbrado',
    });
    const guardado = await documentos.buscarPorId(dte.id);
    expect(guardado!.folio!.valor).toBe(10);
    expect(guardado!.estado.esTimbrado()).toBe(true);
    expect(guardado!.xmlFirmado).toBeNull();
    expect(guardado!.trackId).toBeNull();
    expect(guardado!.sobreId).toBeNull();
  });

  it('el folio quemado queda anulado en el día chileno de la reemisión, con su motivo', async () => {
    await sembrarCaf();
    const dte = await boletaRechazada();

    await useCase().execute(dte.id.toString());

    const delDia = await anulados.delDiaChileno(diaChileno(AHORA));
    expect(delDia).toHaveLength(1);
    expect(delDia[0]).toMatchObject({ tipoDte: 39, folio: 1, motivo: 'reemision tras rechazado' });
  });

  it('un documento aceptado limpio NO se reemite', async () => {
    await sembrarCaf();
    const dte = await boletaRechazada();
    // Lo dejamos aceptado reconstruyéndolo: la guarda es de la entidad.
    const aceptado = DocumentoTributario.desdePersistencia(
      { ...(dte as any).props, estado: EstadoDte.ACEPTADO },
      dte.id,
    );
    await documentos.guardar(aceptado);

    await expect(useCase().execute(dte.id.toString())).rejects.toThrow(DteAceptadoNoSeReemiteException);
  });

  // F4.9 del ciclo fiscal del 01-12: el aceptado con reparos ya vale ante el
  // SII. Reemitirlo dejaba dos documentos válidos por la misma venta.
  it('uno aceptado CON REPAROS tampoco se reemite: dice que va con nota de crédito y no anula su folio', async () => {
    await sembrarCaf();
    const dte = await boletaEnviada();
    dte.resolver(EstadoDte.ACEPTADO_CON_REPAROS, 'Aceptado con reparos');
    await documentos.guardar(dte);

    const intento = useCase().execute(dte.id.toString());

    await expect(intento).rejects.toThrow(DteAceptadoNoSeReemiteException);
    await expect(intento).rejects.toThrow(/nota de crédito/);
    const intacto = await documentos.buscarPorId(dte.id);
    expect(intacto!.estado.codigo).toBe('aceptado_con_reparos');
    expect(intacto!.folio!.valor).toBe(1);
    expect(await anulados.delDiaChileno(diaChileno(AHORA))).toHaveLength(0);
  });

  it('un documento todavía en vuelo sigue sin reemitirse: la transición inválida de siempre', async () => {
    await sembrarCaf();
    const dte = await boletaEnviada();

    await expect(useCase().execute(dte.id.toString())).rejects.toThrow(TransicionDteInvalidaException);
  });

  it('sin CAF vigente no cambia NADA: ni el folio, ni el estado, ni el registro de anulados', async () => {
    const dte = await boletaRechazada();

    await expect(useCase().execute(dte.id.toString())).rejects.toThrow(SinCafVigenteException);

    const intacto = await documentos.buscarPorId(dte.id);
    expect(intacto!.folio!.valor).toBe(1);
    expect(intacto!.estado.esRechazado()).toBe(true);
    expect(await anulados.delDiaChileno(diaChileno(AHORA))).toHaveLength(0);
  });

  it('con los datos del cliente corregidos, el documento sale con el receptor nuevo y el resto igual', async () => {
    await sembrarCaf();
    const dte = await boletaRechazada();
    const receptor = {
      rut: '12345678-5',
      razonSocial: 'Juana Pérez',
      giro: null,
      direccion: 'Calle 1',
      comuna: 'Concepción',
      ciudad: null,
    };

    await useCase().porOrigen(dte.documentoOrigenId.toString(), { receptor });

    const guardado = await documentos.buscarPorId(dte.id);
    expect(guardado!.datosOrigen.receptor).toEqual(receptor);
    expect((guardado!.datosOrigen.emisor as { rut: string }).rut).toBe('76123456-0');
  });

  /**
   * EL NEGOCIO DE HOY (29-11-2026): el SII rechazó por un dato del negocio, el
   * dueño lo corrigió, y el reenvío tiene que salir con lo corregido. Antes
   * salía con el emisor guardado y volvía rechazado.
   */
  describe('con los datos del negocio de hoy', () => {
    const EMISOR_VIEJO: EmisorFiscal = {
      rut: '76123456-0',
      razonSocial: 'MINIMARKET LA ESQUNA SPA',
      giro: 'VENTA AL POR MENOR',
      actividadEconomica: [471100],
      direccionOrigen: 'LOS CARRERA 100',
      comunaOrigen: 'CONCEPCION',
      fechaResolucion: '2014-08-22',
      numeroResolucion: 80,
      codigoSucursalSii: null,
    };
    it('la razón social corregida va en el reenvío', async () => {
      await sembrarCaf();
      const dte = await boletaRechazada(EMISOR_VIEJO);
      const corregido = { ...EMISOR_VIEJO, razonSocial: 'MINIMARKET LA ESQUINA SPA' };

      await useCase(corregido).execute(dte.id.toString());

      const guardado = await documentos.buscarPorId(dte.id);
      expect(guardado!.datosOrigen.emisor).toEqual(corregido);
    });

    it('si quien reenvía está en otro local, el local queda el de la venta', async () => {
      await sembrarCaf();
      const delLocal = { ...EMISOR_VIEJO, codigoSucursalSii: '81234567', direccionOrigen: 'AV. COSTANERA 450', comunaOrigen: 'TALCAHUANO' };
      const dte = await boletaRechazada(delLocal);
      const desdeLaCasaMatriz = { ...EMISOR_VIEJO, giro: 'VENTA AL POR MENOR DE ALIMENTOS' };

      await useCase(desdeLaCasaMatriz).execute(dte.id.toString());

      const guardado = await documentos.buscarPorId(dte.id);
      expect(guardado!.datosOrigen.emisor).toEqual({ ...delLocal, giro: 'VENTA AL POR MENOR DE ALIMENTOS' });
    });
  });

  it('avisa con dte.reemitido: la venta tiene que dejar de estar rechazada', async () => {
    await sembrarCaf();
    const dte = await boletaRechazada();

    await useCase().execute(dte.id.toString());

    const eventos = publisher.publish.mock.calls.flatMap(([lote]) => lote as Array<{ eventName: string }>);
    expect(eventos.find((e) => e.eventName === 'dte.reemitido')).toMatchObject({
      documentoOrigenId: dte.documentoOrigenId.toString(),
      tipoDte: 39,
      folio: 10,
      folioAnulado: 1,
      receptorCorregido: false,
    });
  });

  it('el folio quemado queda anotado con su documento, para decir "el 1 quedó anulado"', async () => {
    await sembrarCaf();
    const dte = await boletaRechazada();

    await useCase().execute(dte.id.toString());

    expect(await anulados.delDocumento(dte.id.toString())).toEqual([1]);
  });

  it('una venta sin documento ante el SII devuelve null', async () => {
    expect(await useCase().porOrigen(UniqueEntityId.crear().toString())).toBeNull();
  });

  it('un id que no existe devuelve null, sin inventar un 500', async () => {
    expect(await useCase().execute(UniqueEntityId.crear().toString())).toBeNull();
  });
});
