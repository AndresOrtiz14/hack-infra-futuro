import { AmbienteSii } from '../../domain/value-objects/ambiente-sii.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { CertificadoDigital } from '../../domain/entities/certificado-digital.entity';
import { Caf } from '../../domain/entities/caf.entity';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { Folio } from '../../domain/value-objects/folio.vo';
import { TrackId } from '../../domain/value-objects/track-id.vo';
import { RangoFolios } from '../../domain/value-objects/rango-folios.vo';
import { ArchivoCaf } from '../../domain/value-objects/archivo-caf.vo';
import {
  EmisorDtePort,
  EstadoConsulta,
  EstadoConsultaSobre,
  DocumentoParaSobre,
  ReferenciaSobre,
} from '../../domain/ports/emisor-dte.port';
import { CredencialesFirma } from '../../domain/ports/almacen-firma.port';
import { InMemoryDocumentoTributarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-documento-tributario.repository';
import { InMemorySobreEnvioRepository } from '../../infrastructure/persistence/in-memory/in-memory-sobre-envio.repository';
import { InMemoryCafRepository } from '../../infrastructure/persistence/in-memory/in-memory-caf.repository';
import { InMemoryCertificadoRepository } from '../../infrastructure/persistence/in-memory/in-memory-certificado.repository';
import { SobreEnvio } from '../../domain/entities/sobre-envio.entity';
import { ResolverSobreEnDudaUseCase } from './resolver-sobre-en-duda.use-case';
import { EnviarSobresPendientesUseCase, PoliticaSobres, POLITICA_SOBRES_POR_DEFECTO } from './enviar-sobres-pendientes.use-case';
import {
  CafDeOtroRutAlTimbrarException,
  EnvioLimitadoPorElSiiException,
  EnvioRechazadoPorElSiiException,
  EnvioSinRespuestaDelSiiException,
  SiiNoDisponibleException,
} from '../../fiscal.exceptions';

const AHORA = new Date('2026-07-14T12:00:00.000Z');
const minutosAntes = (min: number) => new Date(AHORA.getTime() - min * 60_000);

/** Emisor de prueba: registra los sobres enviados y permite forzar fallas. */
class EmisorEspia implements EmisorDtePort {
  generaciones = 0;
  sobresEnviados: Array<{ cantidad: number; esBoleta: boolean }> = [];
  fallarGeneracionDeFolios = new Set<number>();
  /** El error con que falla la generación de esos folios. */
  errorDeGeneracion: Error = new Error('falla simulada de generación');
  fallarEnvio = false;
  /** Si viene, el envío falla con ESTE error (el que lanzaría el canal de verdad). */
  errorDeEnvio: Error | null = null;
  /** El SII rechaza la subida de todo sobre que lleve este folio. */
  folioMalo: number | null = null;
  private secuencia = 0;

  async generarDte(dte: DocumentoTributario): Promise<string> {
    this.generaciones++;
    if (this.fallarGeneracionDeFolios.has(dte.folio!.valor)) {
      throw this.errorDeGeneracion;
    }
    return `<xml folio="${dte.folio!.valor}"/>`;
  }

  async enviarSobre(documentos: DocumentoParaSobre[], esBoleta: boolean): Promise<{ trackId: TrackId }> {
    if (this.errorDeEnvio !== null) {
      throw this.errorDeEnvio;
    }
    if (this.fallarEnvio) {
      throw new Error('proveedor caído');
    }
    if (this.folioMalo !== null && documentos.some((d) => d.dte.folio!.valor === this.folioMalo)) {
      throw new EnvioRechazadoPorElSiiException('al subir', 'STATUS 7: el esquema del archivo es inválido');
    }
    this.sobresEnviados.push({ cantidad: documentos.length, esBoleta });
    return { trackId: TrackId.crear(`TRK-${++this.secuencia}`) };
  }

  async consultarEstadoSobre(_: ReferenciaSobre): Promise<EstadoConsultaSobre> {
    throw new Error('no aplica en este spec');
  }
  async consultarEstadoDte(): Promise<EstadoConsulta> {
    throw new Error('no aplica en este spec');
  }
  async obtenerPdf(): Promise<Buffer> {
    throw new Error('no aplica en este spec');
  }
}

describe('EnviarSobresPendientesUseCase (Track G2: batching)', () => {
  let documentos: InMemoryDocumentoTributarioRepository;
  let sobres: InMemorySobreEnvioRepository;
  let cafs: InMemoryCafRepository;
  let certificados: InMemoryCertificadoRepository;
  let emisor: EmisorEspia;
  let publisher: { publish: jest.Mock };

  const almacenFirma = {
    obtenerCredenciales: async (): Promise<CredencialesFirma> => ({
      pfx: Buffer.from('pfx'),
      password: 'clave',
      rutTitular: '11111111-1',
    }),
  };

  beforeEach(async () => {
    documentos = new InMemoryDocumentoTributarioRepository();
    sobres = new InMemorySobreEnvioRepository(documentos);
    cafs = new InMemoryCafRepository();
    certificados = new InMemoryCertificadoRepository();
    emisor = new EmisorEspia();
    publisher = { publish: jest.fn() };

    await certificados.guardar(
      CertificadoDigital.crear({
        rutContribuyente: Rut.crear('76123456-0'),
        notValidAfter: new Date('2030-01-01'),
        serie: 'serie-1',
      }),
    );
    await cafs.guardar(
      Caf.crear({
        tipoDte: TipoDte.BOLETA,
        ambiente: AmbienteSii.CERTIFICACION,
        rango: RangoFolios.crear(1, 500),
        archivo: ArchivoCaf.crear({ contenidoXml: '<CAF/>' }),
        fechaAutorizacion: minutosAntes(60 * 24),
      }),
    );
    await cafs.guardar(
      Caf.crear({
        tipoDte: TipoDte.FACTURA,
        ambiente: AmbienteSii.CERTIFICACION,
        rango: RangoFolios.crear(1000, 1500),
        archivo: ArchivoCaf.crear({ contenidoXml: '<CAF/>' }),
        fechaAutorizacion: minutosAntes(60 * 24),
      }),
    );
  });

  function crearUseCase(
    politica: Partial<PoliticaSobres> = {},
    reloj: () => Date = () => AHORA,
  ): EnviarSobresPendientesUseCase {
    return new EnviarSobresPendientesUseCase(
      documentos,
      sobres,
      cafs,
      certificados,
      almacenFirma,
      emisor,
      publisher,
      { ...POLITICA_SOBRES_POR_DEFECTO, ...politica },
      reloj,
    );
  }

  async function timbrada(folio: number, timbradoEn: Date, tipo: TipoDte = TipoDte.BOLETA): Promise<DocumentoTributario> {
    const dte = DocumentoTributario.crear({
      tipoDte: tipo,
      documentoOrigenId: UniqueEntityId.crear(),
      datosOrigen: { emisor: { rut: '76123456-0' } } as any,
    });
    dte.timbrar(Folio.crear(folio), timbradoEn);
    await documentos.guardar(dte);
    return dte;
  }

  it('sin pendientes no llama al proveedor', async () => {
    const resultado = await crearUseCase().execute();
    expect(resultado).toEqual({ procesados: 0, enviados: 0, fallidos: 0, sobres: 0, retenidos: 0 });
    expect(emisor.generaciones).toBe(0);
  });

  it('boletas jóvenes y pocas: siguen acumulando, CERO llamadas al proveedor', async () => {
    await timbrada(1, minutosAntes(5));
    await timbrada(2, minutosAntes(3));

    const resultado = await crearUseCase({ ventanaBoletasMin: 30, maxBoletasPorSobre: 100 }).execute();

    expect(resultado.sobres).toBe(0);
    expect(resultado.procesados).toBe(0);
    expect(emisor.generaciones).toBe(0);
    expect(emisor.sobresEnviados).toHaveLength(0);
  });

  it('la ventana vencida del más viejo flushea TODO el grupo en un sobre (trackId y sobreId compartidos)', async () => {
    const vieja = await timbrada(1, minutosAntes(31));
    const joven = await timbrada(2, minutosAntes(1));

    const resultado = await crearUseCase({ ventanaBoletasMin: 30 }).execute();

    expect(resultado).toEqual({ procesados: 2, enviados: 2, fallidos: 0, sobres: 1, retenidos: 0 });
    expect(emisor.sobresEnviados).toEqual([{ cantidad: 2, esBoleta: true }]);

    const dteVieja = (await documentos.buscarPorId(vieja.id))!;
    const dteJoven = (await documentos.buscarPorId(joven.id))!;
    expect(dteVieja.estado.codigo).toBe('enviado');
    expect(dteJoven.estado.codigo).toBe('enviado');
    expect(dteVieja.trackId!.valor).toBe(dteJoven.trackId!.valor);
    expect(dteVieja.sobreId!.equals(dteJoven.sobreId)).toBe(true);

    const sobre = (await sobres.buscarPorId(dteVieja.sobreId!))!;
    expect(sobre.cantidadDocumentos).toBe(2);
    expect(sobre.rutEmisor).toBe('76123456-0');
    expect(sobre.estado).toBe('enviado');
  });

  it('UN sobre por corrida: el backlog se drena de a un sobre, no de una sentada', async () => {
    // El reclamo se acota a lo que entra en un sobre. Antes se marcaba el
    // backlog ENTERO con el TTL estampado al inicio de la corrida: con
    // cientos de boletas acumuladas (una caída del proveedor) la corrida
    // tardaba más que el TTL y los DTE que todavía esperaban su turno vencían
    // su reclamo a mitad de camino, el cron de cada minuto los tomaba de nuevo
    // y los mismos folios viajaban al SII en dos sobres.
    for (let folio = 1; folio <= 5; folio++) {
      await timbrada(folio, minutosAntes(5));
    }

    const primera = await crearUseCase({ maxBoletasPorSobre: 2, ventanaBoletasMin: 30 }).execute();

    expect(primera.sobres).toBe(1);
    expect(primera.enviados).toBe(2);
    expect(emisor.sobresEnviados).toEqual([{ cantidad: 2, esBoleta: true }]);
    expect(await documentos.pendientesDeEnvio()).toHaveLength(3);

    // Y la corrida siguiente (el cron corre cada minuto) toma el sobre que
    // sigue, sin repetir ninguno de los que ya viajaron.
    const segunda = await crearUseCase({ maxBoletasPorSobre: 2, ventanaBoletasMin: 30 }).execute();
    expect(segunda.sobres).toBe(1);
    expect(segunda.enviados).toBe(2);
    expect(await documentos.pendientesDeEnvio()).toHaveLength(1);
    expect(emisor.sobresEnviados).toHaveLength(2);
  });

  it('boletas y facturas van en sobres SEPARADOS (envelopes distintos del SII)', async () => {
    await timbrada(1, minutosAntes(40));
    await timbrada(1000, minutosAntes(1), TipoDte.FACTURA);

    const resultado = await crearUseCase({ ventanaBoletasMin: 30, ventanaOtrosMin: 0 }).execute();

    expect(resultado.sobres).toBe(2);
    expect(emisor.sobresEnviados).toEqual([
      { cantidad: 1, esBoleta: true },
      { cantidad: 1, esBoleta: false },
    ]);
  });

  it('las facturas con ventana 0 salen apenas existen, sin esperar acumulación', async () => {
    await timbrada(1000, AHORA, TipoDte.FACTURA);

    const resultado = await crearUseCase({ ventanaOtrosMin: 0 }).execute();

    expect(resultado).toEqual({ procesados: 1, enviados: 1, fallidos: 0, sobres: 1, retenidos: 0 });
  });

  it('si el envío del sobre falla, el XML generado queda persistido y el reintento NO re-genera', async () => {
    await timbrada(1, minutosAntes(40));
    await timbrada(2, minutosAntes(35));

    emisor.fallarEnvio = true;
    const primera = await crearUseCase().execute();
    expect(primera.fallidos).toBe(2);
    expect(primera.sobres).toBe(0);
    expect(emisor.generaciones).toBe(2);

    // Los DTEs siguen timbrados pero con su XML firmado a bordo.
    const pendientes = await documentos.pendientesDeEnvio();
    expect(pendientes).toHaveLength(2);
    expect(pendientes.every((d) => d.xmlFirmado !== null)).toBe(true);

    // El reintento espera un minuto (F4.5) y parte el sobre rechazado en dos.
    emisor.fallarEnvio = false;
    const segunda = await crearUseCase({}, () => new Date(AHORA.getTime() + 60_000)).execute();
    expect(segunda.enviados).toBe(2);
    expect(segunda.sobres).toBe(2);
    expect(emisor.generaciones).toBe(2); // cero generaciones nuevas: reuso del XML

    // El intento fallido dejó su rastro: un sobre 'fallido' con la glosa del
    // proveedor, sin track. El exitoso es otro sobre, 'enviado' y con track.
    const fallidos = await sobres.porEstado('fallido');
    expect(fallidos).toHaveLength(1);
    expect(fallidos[0].glosa).toBe('proveedor caído');
    expect(fallidos[0].trackId).toBeNull();
    expect(await sobres.porEstado('enviado')).toHaveLength(2);
  });

  it('el sobre ya existe, en "enviando", cuando el proveedor recién está recibiendo el archivo (P4)', async () => {
    await timbrada(1, minutosAntes(40));
    let estadoDuranteElEnvio: string | undefined;
    const enviarOriginal = emisor.enviarSobre.bind(emisor);
    emisor.enviarSobre = async (documentosDelSobre, esBoleta) => {
      // Antes el sobre recién se persistía DESPUÉS de esta llamada: un crash
      // acá dejaba al SII con un sobre del que el sistema no sabía nada.
      estadoDuranteElEnvio = (await sobres.porEstado('enviando'))[0]?.estado;
      return enviarOriginal(documentosDelSobre, esBoleta);
    };

    await crearUseCase().execute();

    expect(estadoDuranteElEnvio).toBe('enviando');
    expect(await sobres.porEstado('enviando')).toHaveLength(0); // terminó 'enviado'
    expect(await sobres.porEstado('enviado')).toHaveLength(1);
  });

  it('una generación que falla deja ese DTE para la próxima corrida sin frenar al resto del sobre', async () => {
    await timbrada(1, minutosAntes(40));
    await timbrada(2, minutosAntes(35));
    emisor.fallarGeneracionDeFolios.add(2);

    const resultado = await crearUseCase().execute();

    expect(resultado.enviados).toBe(1);
    expect(resultado.fallidos).toBe(1);
    expect(resultado.sobres).toBe(1);
    expect(await documentos.pendientesDeEnvio()).toHaveLength(1);
  });

  it('dos corridas encimadas (el botón y el cron) arman UN solo sobre', async () => {
    // P6: antes las dos corridas leían el mismo lote con un SELECT pelado y
    // los mismos folios viajaban al SII en dos sobres con dos números de
    // seguimiento. El reclamo hace que la segunda vea la cola vacía. En
    // Postgres lo garantiza el UPDATE atómico con SKIP LOCKED; acá se fija la
    // semántica visible con el doble in-memory.
    await timbrada(1, minutosAntes(40));
    await timbrada(2, minutosAntes(35));

    // El proveedor se queda "colgado" hasta que el test lo suelte: la segunda
    // corrida entra mientras la primera todavía está en la red, que es la
    // ventana real del defecto.
    let soltarEnvio!: () => void;
    const envioLento = new Promise<void>((resolve) => (soltarEnvio = resolve));
    const enviarOriginal = emisor.enviarSobre.bind(emisor);
    emisor.enviarSobre = async (documentosDelSobre, esBoleta) => {
      const respuesta = await enviarOriginal(documentosDelSobre, esBoleta);
      await envioLento;
      return respuesta;
    };

    const primera = crearUseCase().execute();
    const segunda = await crearUseCase().execute();
    soltarEnvio();
    const resultadoPrimera = await primera;

    expect(segunda).toEqual({ procesados: 0, enviados: 0, fallidos: 0, sobres: 0, retenidos: 0 });
    expect(resultadoPrimera.sobres).toBe(1);
    expect(resultadoPrimera.enviados).toBe(2);
    expect(emisor.sobresEnviados).toHaveLength(1);
  });

  /**
   * EL RECLAMO QUE VENCÍA A MITAD DE LA CORRIDA.
   *
   * El TTL se estampaba UNA vez, al principio, para el backlog entero. Tras
   * una caída del proveedor —cientos de boletas acumuladas— la corrida tardaba
   * más de 5 minutos y los DTE que todavía esperaban su turno vencían su
   * reclamo antes de viajar: el cron de cada minuto los tomaba de nuevo y los
   * mismos folios llegaban al SII en dos sobres con dos números de
   * seguimiento.
   */
  it('si otra corrida se llevó los DTE mientras se firmaban, este sobre ya no los manda', async () => {
    await timbrada(1, minutosAntes(40));
    await timbrada(2, minutosAntes(35));

    const reloj = { ahora: AHORA };
    const generarOriginal = emisor.generarDte.bind(emisor);
    emisor.generarDte = async (dte: DocumentoTributario) => {
      const xml = await generarOriginal(dte);
      // Firmar el lote tardó MÁS que el TTL: la marca de esta corrida venció y
      // la corrida siguiente del cron se llevó lo que quedaba.
      reloj.ahora = new Date(AHORA.getTime() + 400_000);
      await documentos.reclamarPendientesDeEnvio(reloj.ahora, { soloBoletas: true, limite: 100 });
      return xml;
    };

    const resultado = await crearUseCase({}, () => reloj.ahora).execute();

    // Ni un folio viaja acá: están en manos de la otra corrida, que es la que
    // los va a mandar. Antes salían en ESTE sobre y otra vez en el de ella.
    expect(emisor.sobresEnviados).toHaveLength(0);
    expect(resultado.sobres).toBe(0);
    expect(resultado.fallidos).toBe(2);
  });

  /**
   * ANTE LA DUDA DE SI UN SOBRE LLEGÓ, NO SE REENVÍA SOLO.
   *
   * Un sobre 'enviando' es un proceso que murió entre subir el archivo y
   * anotar la respuesta. Esa constancia no la leía NADIE: los DTE volvían
   * solos al vencer el TTL y la corrida siguiente los mandaba de nuevo, los
   * mismos folios, a los cinco minutos y en silencio.
   */
  describe('el sobre que quedó en duda', () => {
    /** Deja el estado exacto de un proceso que murió justo después de subir. */
    async function sobreEnDuda(): Promise<{ sobre: SobreEnvio; dte: DocumentoTributario }> {
      const dte = await timbrada(1, minutosAntes(40));
      dte.registrarXmlFirmado('<xml folio="1"/>');
      const sobre = SobreEnvio.crear({
        tipoSobre: 'boleta',
        rutEmisor: '76123456-0',
        cantidadDocumentos: 1,
        enviadoEn: minutosAntes(40),
        primeraConsultaEn: AHORA,
      });
      dte.reservarEnSobre(sobre.id);
      await sobres.guardarConDocumentos(sobre, [dte]);
      return { sobre, dte };
    }

    it('retiene SUS documentos y no los reenvía, pero no frena a los demás', async () => {
      await sobreEnDuda();
      const libre = await timbrada(2, minutosAntes(35));

      const resultado = await crearUseCase().execute();

      // El folio 1 se queda quieto; el 2, que no tiene nada que ver, viaja.
      expect(resultado.retenidos).toBe(1);
      expect(resultado.enviados).toBe(1);
      expect(emisor.sobresEnviados).toEqual([{ cantidad: 1, esBoleta: true }]);
      expect((await documentos.buscarPorId(libre.id))!.estado.codigo).toBe('enviado');

      // Y por más corridas que pasen, el retenido sigue retenido: nadie
      // reenvía un folio que pudo haber llegado al SII.
      const segunda = await crearUseCase().execute();
      expect(segunda.enviados).toBe(0);
      expect(segunda.retenidos).toBe(1);
      expect(emisor.sobresEnviados).toHaveLength(1);
    });

    it('avisa al negocio: publica fiscal.envio-en-duda con el sobre y cuántos folios retiene', async () => {
      const { sobre } = await sobreEnDuda();

      await crearUseCase().execute();

      const eventos = publisher.publish.mock.calls.flatMap(([lote]) => lote as Array<{ eventName: string }>);
      expect(eventos.filter((e) => e.eventName === 'fiscal.envio-en-duda')).toEqual([
        expect.objectContaining({ aggregateId: sobre.id.toString(), cantidadDocumentos: 1, tipoSobre: 'boleta' }),
      ]);
    });

    it('el humano dice que NO llegó: los folios sueltan la reserva y viajan en un sobre nuevo', async () => {
      const { sobre, dte } = await sobreEnDuda();

      await new ResolverSobreEnDudaUseCase(sobres, documentos, publisher).execute(
        sobre.id.toString(),
        { llego: false, motivo: 'el SII no tiene ningún envío de esa hora' },
      );

      expect((await sobres.buscarPorId(sobre.id))!.estado).toBe('fallido');
      const resultado = await crearUseCase().execute();
      expect(resultado.enviados).toBe(1);
      expect(resultado.retenidos).toBe(0);
      // Sin re-generar: el XML ya estaba firmado, así que el folio no se quema
      // de nuevo.
      expect(emisor.generaciones).toBe(0);
      expect((await documentos.buscarPorId(dte.id))!.estado.codigo).toBe('enviado');
    });

    it('el humano dice que SÍ llegó: el sobre queda enviado con su track y esos folios no vuelven a viajar', async () => {
      const { sobre, dte } = await sobreEnDuda();

      await new ResolverSobreEnDudaUseCase(sobres, documentos, publisher).execute(
        sobre.id.toString(),
        { llego: true, trackId: 'TRK-RESCATADO' },
      );

      const resuelto = (await sobres.buscarPorId(sobre.id))!;
      expect(resuelto.estado).toBe('enviado');
      expect(resuelto.trackId!.valor).toBe('TRK-RESCATADO');
      const documento = (await documentos.buscarPorId(dte.id))!;
      expect(documento.estado.codigo).toBe('enviado');
      expect(documento.trackId!.valor).toBe('TRK-RESCATADO');

      // Y la corrida siguiente no tiene nada que mandar: ese folio ya viajó.
      const resultado = await crearUseCase().execute();
      expect(resultado.enviados).toBe(0);
      expect(emisor.sobresEnviados).toHaveLength(0);
    });
  });

  /**
   * EL SII QUE NO CONTESTA NO ES UN SII QUE RECHAZA. El corte por tiempo con
   * el sobre ya en el cable puede dejarlo recibido: tratarlo como rechazo
   * soltaba los documentos y la corrida siguiente los mandaba con los mismos
   * folios. Va por el mismo camino del proceso que murió a mitad: en duda.
   */
  describe('cuando el envío no termina bien', () => {
    it('RECHAZO DE VERDAD: el sobre queda fallido y los folios vuelven a la cola', async () => {
      await timbrada(1, minutosAntes(40));
      await timbrada(2, minutosAntes(35));
      emisor.errorDeEnvio = new EnvioRechazadoPorElSiiException('al mandar', 'el SII contestó 400');

      await crearUseCase().execute();

      expect(await sobres.porEstado('fallido')).toHaveLength(1);
      expect(await documentos.pendientesDeEnvio()).toHaveLength(2);
      emisor.errorDeEnvio = null;
      expect((await crearUseCase({}, () => new Date(AHORA.getTime() + 60_000)).execute()).enviados).toBe(2);
    });

    it('CORTE POR TIEMPO: el sobre queda en duda, sus folios retenidos y NO se reenvían solos', async () => {
      await timbrada(1, minutosAntes(40));
      await timbrada(2, minutosAntes(35));
      emisor.errorDeEnvio = new EnvioSinRespuestaDelSiiException('al mandar el sobre', 'The operation was aborted due to timeout');

      const primera = await crearUseCase().execute();

      expect(primera.enviados).toBe(0);
      expect(await sobres.porEstado('fallido')).toHaveLength(0);
      const [enDuda] = await sobres.porEstado('enviando');
      expect(enDuda).toBeDefined();
      // Siguen reservados en ESE sobre: el reclamo no los vuelve a tomar.
      const reservados = await documentos.pendientesDeEnvio();
      expect(reservados.map((d) => d.sobreId?.toString())).toEqual([enDuda.id.toString(), enDuda.id.toString()]);

      // El SII vuelve a contestar: igual no se manda nada, porque esos folios
      // pudieron haber llegado. Pasada la gracia, se avisan como retenidos.
      emisor.errorDeEnvio = null;
      const despues = await crearUseCase({}, () => new Date(AHORA.getTime() + 20 * 60_000)).execute();
      expect(despues.enviados).toBe(0);
      expect(despues.retenidos).toBe(2);
      expect(emisor.sobresEnviados).toHaveLength(0);
    });
  });

  /**
   * F4.5 del ciclo fiscal del 01-12: el sobre que el SII rechaza al subirlo se
   * reintentaba cada minuto para siempre, y uno malo trababa a todos.
   */
  describe('cuando el SII rechaza la subida una y otra vez', () => {
    const enMinutos = (min: number) => () => new Date(AHORA.getTime() + min * 60_000);

    it('cada intento espera más: 1, 5, 15 y 60 minutos, con tope de 60', async () => {
      await timbrada(1, minutosAntes(40));
      emisor.errorDeEnvio = new EnvioRechazadoPorElSiiException('al subir', 'STATUS 7');
      const intentosHechos: number[] = [];
      let llamadas = 0;
      const enviar = emisor.enviarSobre.bind(emisor);
      emisor.enviarSobre = async (...args) => {
        llamadas++;
        return enviar(...args);
      };

      let minuto = 0;
      for (const espera of [1, 5, 15, 60, 60]) {
        await crearUseCase({}, enMinutos(minuto)).execute();
        intentosHechos.push(llamadas);
        // Un minuto antes de que se cumpla la espera, no sale nada.
        await crearUseCase({}, enMinutos(minuto + espera - 1)).execute();
        expect(llamadas).toBe(intentosHechos[intentosHechos.length - 1]);
        minuto += espera;
      }
      expect(intentosHechos).toEqual([1, 2, 3, 4, 5]);
      expect(emisor.generaciones).toBe(1);
      expect((await documentos.pendientesDeEnvio())[0].intentosDeSubida).toBe(5);
    });

    it('con el 405 (demasiadas peticiones) espera 15 minutos y no cuenta el intento', async () => {
      await timbrada(1, minutosAntes(40));
      emisor.errorDeEnvio = new EnvioLimitadoPorElSiiException('al subir', 'exceso de peticiones');

      await crearUseCase().execute();

      const [dte] = await documentos.pendientesDeEnvio();
      expect(dte.intentosDeSubida).toBe(0);
      expect(await documentos.reclamarPendientesDeEnvio(enMinutos(14)())).toHaveLength(0);
      expect(await documentos.reclamarPendientesDeEnvio(enMinutos(15)())).toHaveLength(1);
    });

    it('el sobre rechazado se parte en dos hasta dejar solo al documento malo', async () => {
      for (let folio = 1000; folio < 1004; folio++) {
        await timbrada(folio, minutosAntes(40 - (folio - 1000)), TipoDte.FACTURA);
      }
      emisor.folioMalo = 1000;

      await crearUseCase().execute(); // los 4 juntos: rechazado
      expect(emisor.sobresEnviados).toHaveLength(0);

      await crearUseCase({}, enMinutos(1)).execute(); // [1000, 1001] rechazado; [1002, 1003] pasa
      expect(emisor.sobresEnviados).toEqual([{ cantidad: 2, esBoleta: false }]);

      await crearUseCase({}, enMinutos(1 + 5)).execute(); // [1000] rechazado; [1001] pasa
      expect(emisor.sobresEnviados).toEqual([
        { cantidad: 2, esBoleta: false },
        { cantidad: 1, esBoleta: false },
      ]);

      const quedan = await documentos.pendientesDeEnvio();
      expect(quedan.map((d) => d.folio!.valor)).toEqual([1000]);
      expect(quedan[0].intentosDeSubida).toBe(3);
    });

    /**
     * R2.1 del repaso fiscal: con un reloj que avanza, como el de verdad, la
     * primera mitad renovaba su marca y movía la hora de referencia; la
     * segunda mitad seguía con la marca vieja, no salía y quedaba tomada 5
     * minutos. Las boletas buenas no salían mientras una mala estuviera
     * primera.
     */
    it('con un reloj que avanza, la mitad buena sale en la misma corrida', async () => {
      const relojQueAvanza = (desde: number) => {
        let llamadas = 0;
        return () => new Date(AHORA.getTime() + desde * 60_000 + llamadas++);
      };
      for (let folio = 1000; folio < 1004; folio++) {
        await timbrada(folio, minutosAntes(40 - (folio - 1000)), TipoDte.FACTURA);
      }
      emisor.folioMalo = 1000;

      await crearUseCase({}, relojQueAvanza(0)).execute(); // los 4 juntos: rechazado
      const segunda = await crearUseCase({}, relojQueAvanza(1)).execute(); // [1000, 1001] rechazado; [1002, 1003] pasa

      expect(emisor.sobresEnviados).toEqual([{ cantidad: 2, esBoleta: false }]);
      expect(segunda).toMatchObject({ enviados: 2, sobres: 1 });
      const quedan = await documentos.pendientesDeEnvio();
      expect(quedan.map((d) => d.folio!.valor)).toEqual([1000, 1001]);
    });

    it('al cuarto rechazo le avisa al administrador, una sola vez', async () => {
      await timbrada(1, minutosAntes(40));
      emisor.errorDeEnvio = new EnvioRechazadoPorElSiiException('al subir', 'STATUS 7: el esquema del archivo es inválido');
      const avisos = () =>
        (publisher.publish.mock.calls as Array<[Array<{ eventName: string; rechazosSeguidos?: number | null }>]>)
          .flatMap(([eventos]) => eventos)
          .filter((e) => e.eventName === 'fiscal.envio-en-duda');

      let minuto = 0;
      for (const espera of [1, 5, 15]) {
        await crearUseCase({}, enMinutos(minuto)).execute();
        minuto += espera;
      }
      expect(avisos()).toHaveLength(0);

      await crearUseCase({}, enMinutos(minuto)).execute(); // cuarto
      expect(avisos()).toHaveLength(1);
      expect(avisos()[0].rechazosSeguidos).toBe(4);

      await crearUseCase({}, enMinutos(minuto + 60)).execute(); // quinto
      expect(avisos()).toHaveLength(1);
    });

    it('un lote partido que falla en sus dos mitades en la misma corrida avisa una sola vez (F5.11)', async () => {
      for (let folio = 1000; folio < 1004; folio++) {
        await timbrada(folio, minutosAntes(40 - (folio - 1000)), TipoDte.FACTURA);
      }
      emisor.errorDeEnvio = new EnvioRechazadoPorElSiiException('al subir', 'STATUS 7: el esquema del archivo es inválido');
      const avisos = () =>
        (publisher.publish.mock.calls as Array<[Array<{ eventName: string; cantidadDocumentos: number }>]>)
          .flatMap(([eventos]) => eventos)
          .filter((e) => e.eventName === 'fiscal.envio-en-duda');

      let minuto = 0;
      for (const espera of [1, 5, 15]) {
        await crearUseCase({}, enMinutos(minuto)).execute();
        minuto += espera;
      }
      expect(avisos()).toHaveLength(0);

      // Cuarto intento: [1000, 1001] y [1002, 1003] rechazados en la misma corrida.
      await crearUseCase({}, enMinutos(minuto)).execute();
      expect(avisos()).toHaveLength(1);
      expect(avisos()[0].cantidadDocumentos).toBe(4);
    });

    /**
     * R2.5 del repaso fiscal: un solo aviso por corrida sumaba boletas y
     * facturas con la clave de las boletas, y el de facturas no volvía nunca.
     */
    it('si en la misma corrida llegan al tope boletas y facturas, avisa cada tipo por separado', async () => {
      await timbrada(1, minutosAntes(40));
      await timbrada(1000, minutosAntes(40), TipoDte.FACTURA);
      emisor.errorDeEnvio = new EnvioRechazadoPorElSiiException('al subir', 'STATUS 7: el esquema del archivo es inválido');
      const avisos = () =>
        (publisher.publish.mock.calls as Array<[Array<{ eventName: string; tipoSobre: string; cantidadDocumentos: number }>]>)
          .flatMap(([eventos]) => eventos)
          .filter((e) => e.eventName === 'fiscal.envio-en-duda');

      let minuto = 0;
      for (const espera of [1, 5, 15, 60]) {
        await crearUseCase({}, enMinutos(minuto)).execute();
        minuto += espera;
      }

      expect(avisos().map((a) => [a.tipoSobre, a.cantidadDocumentos])).toEqual([
        ['boleta', 1],
        ['dte', 1],
      ]);
    });

    it('si el SII lo recibió y no se pudo anotar, queda en duda: los documentos no se sueltan', async () => {
      await timbrada(1, minutosAntes(40));
      await timbrada(2, minutosAntes(35));
      const guardar = sobres.guardarConDocumentos.bind(sobres);
      let veces = 0;
      sobres.guardarConDocumentos = async (sobre, docs) => {
        if (++veces === 2) throw new Error('se cayó la base');
        return guardar(sobre, docs);
      };

      const resultado = await crearUseCase().execute();

      // En la base el sobre sigue como se anotó antes de subir: 'enviando', con
      // sus documentos reservados. Lo que no pasa es el camino del rechazo.
      expect(resultado).toMatchObject({ enviados: 0, fallidos: 2 });
      expect(emisor.sobresEnviados).toHaveLength(1);
      expect(await sobres.porEstado('fallido')).toHaveLength(0);
      // Y la corrida siguiente no los vuelve a mandar.
      sobres.guardarConDocumentos = guardar;
      await crearUseCase({}, enMinutos(1)).execute();
      expect(emisor.sobresEnviados).toHaveLength(1);
    });
  });

  /**
   * F5.4 del ciclo fiscal: un documento que no se podía firmar (por ejemplo,
   * con folios de otro RUT, F2.5) volvía a la cola al instante y sin sumar
   * intento. Como es el más viejo, la corrida siguiente lo volvía a tomar
   * primero: si llenaban el lote, las boletas buenas no salían nunca.
   */
  describe('los documentos que no se pueden firmar', () => {
    const enMinutos = (min: number) => () => new Date(AHORA.getTime() + min * 60_000);
    const avisos = () =>
      (
        publisher.publish.mock.calls as Array<
          [Array<{ eventName: string; noSeFirmo?: boolean; motivo?: string | null; rechazosSeguidos?: number | null }>]
        >
      )
        .flatMap(([eventos]) => eventos)
        .filter((e) => e.eventName === 'fiscal.envio-en-duda');

    it('con lotes de 2, la tercera boleta, que es buena, sale igual', async () => {
      await timbrada(1, minutosAntes(50));
      await timbrada(2, minutosAntes(45));
      const buena = await timbrada(3, minutosAntes(40));
      emisor.fallarGeneracionDeFolios.add(1);
      emisor.fallarGeneracionDeFolios.add(2);
      emisor.errorDeGeneracion = new CafDeOtroRutAlTimbrarException('99999999-9', '76123456-0');

      await crearUseCase({ maxBoletasPorSobre: 2 }).execute();
      expect(emisor.sobresEnviados).toHaveLength(0);

      // La corrida siguiente, el mismo minuto: las dos malas esperan.
      await crearUseCase({ maxBoletasPorSobre: 2 }).execute();

      expect(emisor.sobresEnviados).toEqual([{ cantidad: 1, esBoleta: true }]);
      expect((await documentos.buscarPorId(buena.id))!.estado.codigo).toBe('enviado');
      const malas = await documentos.pendientesDeEnvio();
      expect(malas.map((d) => [d.folio!.valor, d.intentosDeSubida])).toEqual([
        [1, 1],
        [2, 1],
      ]);
    });

    it('cada intento espera más, y al cuarto le avisa al dueño una vez qué hacer', async () => {
      await timbrada(1, minutosAntes(40));
      emisor.fallarGeneracionDeFolios.add(1);
      emisor.errorDeGeneracion = new CafDeOtroRutAlTimbrarException('99999999-9', '76123456-0');

      let minuto = 0;
      for (const espera of [1, 5, 15]) {
        await crearUseCase({}, enMinutos(minuto)).execute();
        // Antes de que se cumpla la espera, no se vuelve a intentar.
        await crearUseCase({}, enMinutos(minuto + espera - 1)).execute();
        minuto += espera;
      }
      expect(emisor.generaciones).toBe(3);
      expect(avisos()).toHaveLength(0);

      await crearUseCase({}, enMinutos(minuto)).execute(); // cuarto
      expect(avisos()).toHaveLength(1);
      expect(avisos()[0]).toMatchObject({ noSeFirmo: true, rechazosSeguidos: 4, causa: 'folios-de-otro-rut' });
      expect(avisos()[0].motivo).toContain('Carga los folios de tu propio RUT y vuelve a emitir');

      await crearUseCase({}, enMinutos(minuto + 60)).execute(); // quinto
      expect(avisos()).toHaveLength(1);
    });

    it('si después se firma y el SII lo recibe, los intentos fallidos vuelven a cero (R1.4)', async () => {
      const dte = await timbrada(1, minutosAntes(40));
      emisor.fallarGeneracionDeFolios.add(1);

      let minuto = 0;
      for (const espera of [1, 5, 15]) {
        await crearUseCase({}, enMinutos(minuto)).execute();
        minuto += espera;
      }
      expect((await documentos.buscarPorId(dte.id))!.intentosDeSubida).toBe(3);

      emisor.fallarGeneracionDeFolios.clear();
      await crearUseCase({}, enMinutos(minuto)).execute();

      const enviado = (await documentos.buscarPorId(dte.id))!;
      expect(enviado.estado.codigo).toBe('enviado');
      expect(enviado.intentosDeSubida).toBe(0);
    });
  });

  it('sin certificado vigente no se intenta nada contra el proveedor', async () => {
    certificados = new InMemoryCertificadoRepository(); // sin certificados
    await timbrada(1, minutosAntes(40));

    const resultado = await crearUseCase().execute();

    expect(resultado.fallidos).toBe(1);
    expect(emisor.generaciones).toBe(0);
  });

  it('cada tenant arma su propio sobre con sus propios documentos', async () => {
    await TenantContext.run('tenant-a', async () => {
      await certificados.guardar(
        CertificadoDigital.crear({ rutContribuyente: Rut.crear('76123456-0'), notValidAfter: new Date('2030-01-01'), serie: 'a' }),
      );
      await cafs.guardar(
        Caf.crear({
          tipoDte: TipoDte.BOLETA,
          ambiente: AmbienteSii.CERTIFICACION,
          rango: RangoFolios.crear(1, 500),
          archivo: ArchivoCaf.crear({ contenidoXml: '<CAF/>' }),
          fechaAutorizacion: minutosAntes(60 * 24),
        }),
      );
      await timbrada(1, minutosAntes(40));
      await timbrada(2, minutosAntes(40));
    });

    // El tenant B no tiene nada pendiente: su corrida no envía sobres.
    const enTenantB = await TenantContext.run('tenant-b', () => crearUseCase().execute());
    expect(enTenantB.sobres).toBe(0);

    const enTenantA = await TenantContext.run('tenant-a', () => crearUseCase().execute());
    expect(enTenantA.sobres).toBe(1);
    expect(enTenantA.enviados).toBe(2);
  });

  /** Los eventos que publicó la cola, de un nombre. */
  const publicados = <T>(nombre: string): T[] =>
    (publisher.publish.mock.calls as Array<[Array<{ eventName: string }>]>)
      .flatMap(([eventos]) => eventos)
      .filter((e) => e.eventName === nombre) as T[];
  const enMinutos = (min: number) => () => new Date(AHORA.getTime() + min * 60_000);

  /**
   * R1.1 del repaso fiscal: si el SII o internet se caían, la cola lo contaba
   * como rechazo. Sumaba intento, la espera crecía (1, 5, 15, 60) y con el
   * SII caído 22 minutos la boleta salía a los 82.
   */
  describe('cuando el SII no está disponible', () => {
    const caido = () => new SiiNoDisponibleException('al identificarse en certificación', 'fetch failed');

    it('no suma intento y vuelve a probar al minuto', async () => {
      await timbrada(1, minutosAntes(40));
      emisor.errorDeEnvio = caido();

      await crearUseCase().execute();

      const [dte] = await documentos.pendientesDeEnvio();
      expect(dte.intentosDeSubida).toBe(0);
      expect(await sobres.porEstado('fallido')).toHaveLength(1);
      expect(await documentos.reclamarPendientesDeEnvio(AHORA)).toHaveLength(0);
      expect(await documentos.reclamarPendientesDeEnvio(enMinutos(1)())).toHaveLength(1);
    });

    it('con el SII caído 22 minutos, la boleta sale a los pocos minutos de que vuelve, no a los 82', async () => {
      await timbrada(1, minutosAntes(40));
      emisor.errorDeEnvio = caido();

      for (let minuto = 0; minuto < 22; minuto++) {
        await crearUseCase({}, enMinutos(minuto)).execute();
      }
      emisor.errorDeEnvio = null;
      let salioEn: number | null = null;
      for (let minuto = 22; minuto < 30 && salioEn === null; minuto++) {
        if ((await crearUseCase({}, enMinutos(minuto)).execute()).enviados === 1) {
          salioEn = minuto;
        }
      }

      // La caída ya era larga: se probaba cada 5 minutos (R2.8), y salió en
      // el primer intento después de que el SII volvió.
      expect(salioEn).toBe(25);
      expect(emisor.sobresEnviados).toHaveLength(1);
    });

    /**
     * R2.8 del repaso fiscal: con el SII sin contestar, pedir el token espera
     * hasta 30 segundos por negocio en cada corrida, y el cron pasa por todos
     * los negocios en fila. Probar cada minuto una caída larga atrasaba a
     * todos.
     */
    it('pasados 15 minutos de caída, prueba cada 5 minutos en vez de cada minuto', async () => {
      // La boleta debió salir a los 30 minutos de timbrada (la ventana del sobre).
      await timbrada(1, minutosAntes(31));
      emisor.errorDeEnvio = caido();
      const intentosEn: number[] = [];
      const enviar = emisor.enviarSobre.bind(emisor);

      for (let minuto = 0; minuto < 25; minuto++) {
        emisor.enviarSobre = async (...args) => {
          intentosEn.push(minuto);
          return enviar(...args);
        };
        await crearUseCase({}, enMinutos(minuto)).execute();
      }

      // Cada minuto mientras la caída es corta; desde los 15 de atraso, cada 5.
      expect(intentosEn).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 19, 24]);
      expect((await documentos.pendientesDeEnvio())[0].intentosDeSubida).toBe(0);
    });

    it('si la caída dura, avisa que saldrán solas; una caída corta no molesta a nadie', async () => {
      // La boleta debió salir a los 30 minutos de timbrada (la ventana del sobre).
      await timbrada(1, minutosAntes(31));
      emisor.errorDeEnvio = caido();

      for (let minuto = 0; minuto < 14; minuto++) {
        await crearUseCase({}, enMinutos(minuto)).execute();
      }
      expect(publicados('fiscal.envio-al-sii-detenido')).toHaveLength(0);

      await crearUseCase({}, enMinutos(14)).execute(); // 15 minutos de atraso
      const avisos = publicados<{ aggregateId: string; cantidadDocumentos: number }>('fiscal.envio-al-sii-detenido');
      expect(avisos).toHaveLength(1);
      expect(avisos[0]).toMatchObject({ aggregateId: 'sii-no-disponible', cantidadDocumentos: 1 });
      // Y no es el aviso del rechazo repetido: el SII no dijo que no.
      expect(publicados('fiscal.envio-en-duda')).toHaveLength(0);
    });

    it('un rechazo de verdad sigue sumando intento', async () => {
      await timbrada(1, minutosAntes(40));
      emisor.errorDeEnvio = new EnvioRechazadoPorElSiiException('al subir', 'STATUS 7');

      await crearUseCase().execute();

      expect((await documentos.pendientesDeEnvio())[0].intentosDeSubida).toBe(1);
    });
  });

  /**
   * R1.7 del repaso fiscal: había casos trabados que no avisaban a nadie. Si
   * el certificado no abría, la corrida se caía sin aviso; una boleta que
   * pasaba la hora legal sin salir quedaba solo en el log.
   */
  describe('las boletas que pasan la hora sin salir', () => {
    it('si el certificado no abre, la corrida no se cae: los documentos vuelven a la cola y se avisa', async () => {
      await timbrada(1, minutosAntes(70));
      await timbrada(2, minutosAntes(65));
      jest.spyOn(almacenFirma, 'obtenerCredenciales').mockRejectedValueOnce(new Error('clave del certificado incorrecta'));

      const resultado = await crearUseCase().execute();

      expect(resultado).toMatchObject({ procesados: 2, enviados: 0, fallidos: 2 });
      expect(await documentos.reclamarPendientesDeEnvio(AHORA)).toHaveLength(2);
      const [aviso] = publicados<{ aggregateId: string; cantidadDocumentos: number; motivo: string }>(
        'fiscal.envio-al-sii-detenido',
      );
      expect(aviso).toMatchObject({ aggregateId: 'boletas-atrasadas', cantidadDocumentos: 2 });
      expect(aviso.motivo).toMatch(/certificado/);
    });

    it('sin certificado vigente, también se avisa cuántas boletas pasaron la hora', async () => {
      certificados = new InMemoryCertificadoRepository();
      await timbrada(1, minutosAntes(61));
      await timbrada(2, minutosAntes(40));

      await crearUseCase().execute();

      const avisos = publicados<{ aggregateId: string; cantidadDocumentos: number }>('fiscal.envio-al-sii-detenido');
      expect(avisos).toEqual([expect.objectContaining({ aggregateId: 'boletas-atrasadas', cantidadDocumentos: 1 })]);
    });

    it('si el SII la rechaza y pasa la hora, avisa; si salió, no', async () => {
      await timbrada(1, minutosAntes(61));
      emisor.errorDeEnvio = new EnvioRechazadoPorElSiiException('al subir', 'STATUS 7');
      await crearUseCase().execute();
      expect(publicados('fiscal.envio-al-sii-detenido')).toHaveLength(1);

      emisor.errorDeEnvio = null;
      publisher.publish.mockClear();
      await crearUseCase({}, enMinutos(1)).execute();
      expect(publicados('fiscal.envio-al-sii-detenido')).toHaveLength(0);
    });

    /**
     * R2.6 del repaso fiscal: solo contaban las boletas con más de 1 hora, y
     * una factura trabada por el certificado no avisaba nunca.
     */
    it('las facturas trabadas por el certificado también avisan, pasado su propio plazo de 1 día', async () => {
      certificados = new InMemoryCertificadoRepository();
      await timbrada(1000, minutosAntes(24 * 60), TipoDte.FACTURA);
      await timbrada(1001, minutosAntes(24 * 60 - 1), TipoDte.FACTURA);

      await crearUseCase().execute();

      const avisos = publicados<{ aggregateId: string; cantidadDocumentos: number; tipoSobre: string; motivo: string }>(
        'fiscal.envio-al-sii-detenido',
      );
      expect(avisos).toEqual([
        expect.objectContaining({ aggregateId: 'documentos-atrasados', cantidadDocumentos: 1, tipoSobre: 'dte' }),
      ]);
      expect(avisos[0].motivo).toMatch(/certificado/);
    });

    it('una factura de hace unas horas que no sale todavía no avisa', async () => {
      await timbrada(1000, minutosAntes(5 * 60), TipoDte.FACTURA);
      jest.spyOn(almacenFirma, 'obtenerCredenciales').mockRejectedValueOnce(new Error('clave del certificado incorrecta'));

      await crearUseCase().execute();

      expect(publicados('fiscal.envio-al-sii-detenido')).toHaveLength(0);
    });

    it('con el SII caído no manda a revisar el certificado: ya avisa la caída', async () => {
      await timbrada(1, minutosAntes(61));
      emisor.errorDeEnvio = new SiiNoDisponibleException('al identificarse', 'fetch failed');

      await crearUseCase().execute();

      const avisos = publicados<{ aggregateId: string }>('fiscal.envio-al-sii-detenido');
      expect(avisos.map((a) => a.aggregateId)).toEqual(['sii-no-disponible']);
    });

    /**
     * R2.3 del repaso fiscal: una "caída" que no se arregla sola (un error
     * permanente mal leído) callaba el aviso de las boletas atrasadas para
     * siempre. Pasadas 2 horas de atraso, vuelve a salir, con el detalle.
     */
    it('si la "caída" ya lleva 2 horas, el aviso de las boletas atrasadas vuelve a salir con el detalle del error', async () => {
      // Debió salir a los 30 minutos de timbrada: lleva 119 minutos de atraso.
      await timbrada(1, minutosAntes(30 + 119));
      emisor.errorDeEnvio = new SiiNoDisponibleException('al identificarse en certificación', 'fetch failed (ECONNRESET)');

      await crearUseCase().execute();
      expect(publicados<{ aggregateId: string }>('fiscal.envio-al-sii-detenido').map((a) => a.aggregateId)).toEqual([
        'sii-no-disponible',
      ]);

      publisher.publish.mockClear();
      await crearUseCase({}, enMinutos(5)).execute(); // 124 minutos de atraso

      const avisos = publicados<{ aggregateId: string; motivo: string | null }>('fiscal.envio-al-sii-detenido');
      expect(avisos.map((a) => a.aggregateId)).toEqual(['sii-no-disponible', 'boletas-atrasadas']);
      const atrasadas = avisos.find((a) => a.aggregateId === 'boletas-atrasadas')!;
      expect(atrasadas.motivo).toMatch(/más de 2 horas/);
      expect(atrasadas.motivo).toMatch(/ECONNRESET/);
    });
  });
});
