import { EnviarRcofDiarioService, CanalDeFacturaSii } from './enviar-rcof-diario.service';
import { InMemoryDocumentoTributarioRepository } from '../persistence/in-memory/in-memory-documento-tributario.repository';
import { InMemoryRcofEnvioRepository } from '../persistence/in-memory/in-memory-rcof-envio.repository';
import { InMemoryCertificadoRepository } from '../persistence/in-memory/in-memory-certificado.repository';
import { InMemoryFolioAnuladoRepository } from '../persistence/in-memory/in-memory-folio-anulado.repository';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { RcofEnvio } from '../../domain/entities/rcof-envio.entity';
import { CertificadoDigital } from '../../domain/entities/certificado-digital.entity';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { Folio } from '../../domain/value-objects/folio.vo';
import { AmbienteSii } from '../../domain/value-objects/ambiente-sii.vo';
import { AmbienteDeEmisionPort } from '../../domain/ports/ambiente-de-emision.port';
import { AlmacenFirmaPort } from '../../domain/ports/almacen-firma.port';
import { DatosEmisorPort } from '../../domain/ports/datos-emisor.port';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { armarCertificadoDePruebas } from '../sii/certificado-de-pruebas';

/**
 * El lazo completo del RCOF sin red: el canal del SII es un doble que anota lo
 * que le suben, y la firma es un certificado de juguete que firma DE VERDAD —
 * así el XML que se sube acá es un XML firmado real, no un simulacro.
 */

// 15:00 UTC del 14-08 son las 11:00 en Chile: "ayer" chileno es el 13-08.
const AHORA = new Date('2026-08-14T15:00:00Z');
const AYER = '2026-08-13';

const juguete = armarCertificadoDePruebas({ rut: '11111111-1', nombre: 'Firmante de Pruebas' });

class CanalFalso implements CanalDeFacturaSii {
  subidas: { nombre: string; xml: string }[] = [];
  consultas: string[] = [];
  estadoQueContesta = 'EPR';

  async token(): Promise<string> {
    return 'TOKEN-DE-PRUEBA';
  }

  async subir(archivo: { nombre: string; xml: string }): Promise<string> {
    this.subidas.push(archivo);
    return '1234567890';
  }

  async consultar(rutEmpresa: string, trackId: string): Promise<{ estado: string; glosa: string | null }> {
    this.consultas.push(trackId);
    return { estado: this.estadoQueContesta, glosa: null };
  }
}

describe('EnviarRcofDiarioService', () => {
  let documentos: InMemoryDocumentoTributarioRepository;
  let rcofs: InMemoryRcofEnvioRepository;
  let certificados: InMemoryCertificadoRepository;
  let anulados: InMemoryFolioAnuladoRepository;
  let canal: CanalFalso;

  const almacenFirma: AlmacenFirmaPort = {
    obtenerCredenciales: async () => ({
      pfx: juguete.pfx,
      password: juguete.password,
      rutTitular: '11111111-1',
    }),
  };
  const datosEmisor: DatosEmisorPort = {
    obtenerEmisor: async () =>
      ({
        rut: '76123456-0',
        razonSocial: 'Comercio de Pruebas SpA',
        giro: 'Restaurant',
        fechaResolucion: '2020-01-01',
        numeroResolucion: 0,
      }) as any,
  };
  const ambiente = { actual: () => AmbienteSii.CERTIFICACION };

  beforeEach(async () => {
    documentos = new InMemoryDocumentoTributarioRepository();
    rcofs = new InMemoryRcofEnvioRepository();
    certificados = new InMemoryCertificadoRepository();
    anulados = new InMemoryFolioAnuladoRepository();
    canal = new CanalFalso();
    await certificados.guardar(
      CertificadoDigital.crear({
        rutContribuyente: Rut.crear('11.111.111-1'),
        notValidAfter: new Date('2027-01-01T00:00:00Z'),
        serie: 'serie-pruebas',
      }),
    );
  });

  function servicio(reloj: () => Date = () => AHORA): EnviarRcofDiarioService {
    return new EnviarRcofDiarioService(
      documentos,
      rcofs,
      certificados,
      almacenFirma,
      datosEmisor,
      ambiente,
      anulados,
      canal,
      reloj,
    );
  }

  async function boletaDeAyer(folio: number, tipo: TipoDte = TipoDte.BOLETA, total = 11900): Promise<void> {
    const dte = DocumentoTributario.crear({
      tipoDte: tipo,
      documentoOrigenId: UniqueEntityId.crear(),
      datosOrigen: {
        emisor: { rut: '76123456-0' },
        // Mediodía chileno de ayer, para que el día calendario no sea ambiguo.
        fechaEmision: new Date('2026-08-13T16:00:00Z'),
        totales: { neto: 10000, iva: 1900, exento: 0, total },
      } as any,
    });
    dte.timbrar(Folio.crear(folio), new Date('2026-08-13T16:05:00Z'));
    await documentos.guardar(dte);
  }

  it('arma el reporte de ayer desde los folios reales, lo firma y lo sube', async () => {
    await boletaDeAyer(1);
    await boletaDeAyer(2);
    await boletaDeAyer(3);

    const resultado = await servicio().enviarElDiaPendiente();

    expect(resultado).toEqual({ dia: AYER, resultado: 'enviado' });
    expect(canal.subidas).toHaveLength(1);
    const xml = canal.subidas[0].xml;
    expect(xml).toContain('<TipoDocumento>39</TipoDocumento>');
    expect(xml).toContain('<FoliosEmitidos>3</FoliosEmitidos>');
    expect(xml).toContain('<FoliosUtilizados>3</FoliosUtilizados>');
    expect(xml).toContain('<Inicial>1</Inicial>');
    expect(xml).toContain('<Final>3</Final>');
    expect(xml).toContain('<Signature');

    const guardados = await rcofs.delDia(AYER);
    expect(guardados).toHaveLength(1);
    expect(guardados[0].estado).toBe('enviado');
    expect(guardados[0].secuencia).toBe(1);
    expect(guardados[0].trackId).toBe('1234567890');
    expect(guardados[0].xml).toBe(xml);
  });

  it('el mismo día no se sube dos veces: la segunda corrida es no-op', async () => {
    await boletaDeAyer(1);
    await servicio().enviarElDiaPendiente();

    const segunda = await servicio().enviarElDiaPendiente();

    expect(segunda.resultado).toBe('ya_estaba');
    expect(canal.subidas).toHaveLength(1);
  });

  it('un día sin ventas igual se declara, en cero', async () => {
    const resultado = await servicio().enviarElDiaPendiente();

    expect(resultado.resultado).toBe('enviado');
    const xml = canal.subidas[0].xml;
    expect(xml).toContain('<TipoDocumento>39</TipoDocumento>');
    expect(xml).toContain('<FoliosEmitidos>0</FoliosEmitidos>');
  });

  it('el folio quemado por una reemisión sale en FoliosAnulados, con su rango y sumado a los utilizados', async () => {
    await boletaDeAyer(1);
    await anulados.registrar({
      tipoDte: 39,
      folio: 7,
      dia: AYER,
      motivo: 'reemision tras rechazado',
      anuladoEn: new Date('2026-08-13T20:00:00Z'),
    });

    await servicio().enviarElDiaPendiente();

    const xml = canal.subidas[0].xml;
    expect(xml).toContain('<FoliosEmitidos>1</FoliosEmitidos>');
    expect(xml).toContain('<FoliosAnulados>1</FoliosAnulados>');
    expect(xml).toContain('<FoliosUtilizados>2</FoliosUtilizados>');
    expect(xml).toContain('<RangoAnulados>');
  });

  it('un día con SOLO folios anulados igual declara el tipo', async () => {
    await anulados.registrar({
      tipoDte: 39,
      folio: 3,
      dia: AYER,
      motivo: 'reemision tras rechazado',
      anuladoEn: new Date('2026-08-13T20:00:00Z'),
    });

    await servicio().enviarElDiaPendiente();

    const xml = canal.subidas[0].xml;
    expect(xml).toContain('<TipoDocumento>39</TipoDocumento>');
    expect(xml).toContain('<FoliosAnulados>1</FoliosAnulados>');
    expect(xml).toContain('<FoliosEmitidos>0</FoliosEmitidos>');
  });

  it('la nota de crédito del día va en su bloque 61, no como folio anulado', async () => {
    await boletaDeAyer(1);
    await boletaDeAyer(7, TipoDte.NOTA_CREDITO);

    await servicio().enviarElDiaPendiente();

    const xml = canal.subidas[0].xml;
    expect(xml).toContain('<TipoDocumento>61</TipoDocumento>');
    expect(xml).toContain('<FoliosAnulados>0</FoliosAnulados>');
  });

  it('las facturas del día NO entran al resumen: el RCOF es de boletas', async () => {
    await boletaDeAyer(1);
    await boletaDeAyer(500, TipoDte.FACTURA);

    await servicio().enviarElDiaPendiente();

    expect(canal.subidas[0].xml).not.toContain('<TipoDocumento>33</TipoDocumento>');
  });

  it('sin certificado vigente no llama al canal y lo dice', async () => {
    certificados = new InMemoryCertificadoRepository();
    await boletaDeAyer(1);

    const resultado = await servicio().enviarElDiaPendiente();

    expect(resultado.resultado).toBe('sin_firma');
    expect(canal.subidas).toHaveLength(0);
  });

  it('EPR resuelve el envío como aceptado, con la glosa humana', async () => {
    await boletaDeAyer(1);
    await servicio().enviarElDiaPendiente();

    const resueltos = await servicio().consultarVeredictos();

    expect(resueltos).toBe(1);
    const [envio] = await rcofs.delDia(AYER);
    expect(envio.estado).toBe('aceptado');
    expect(envio.glosa).toBe('el SII terminó de procesarlo');
  });

  it('un rechazo deja el día listo para reenviarse con la secuencia siguiente', async () => {
    await boletaDeAyer(1);
    await servicio().enviarElDiaPendiente();
    canal.estadoQueContesta = 'RFR';
    await servicio().consultarVeredictos();

    const reenvio = await servicio().enviarElDiaPendiente();

    expect(reenvio.resultado).toBe('enviado');
    const envios = await rcofs.delDia(AYER);
    expect(envios).toHaveLength(2);
    expect(envios[0].estado).toBe('rechazado');
    expect(envios[1].secuencia).toBe(2);
    expect(canal.subidas[1].xml).toContain('<SecEnvio>2</SecEnvio>');
  });

  it('un estado intermedio del SII no resuelve nada y se vuelve a preguntar', async () => {
    await boletaDeAyer(1);
    await servicio().enviarElDiaPendiente();
    canal.estadoQueContesta = 'PDR';

    const resueltos = await servicio().consultarVeredictos();

    expect(resueltos).toBe(0);
    const [envio] = await rcofs.delDia(AYER);
    expect(envio.estado).toBe('enviado');
  });

  // -- P4+P5: el envío se anota ANTES de viajar --

  it('la fila del envío ya existe, en "enviando", cuando el archivo recién está subiendo', async () => {
    await boletaDeAyer(1);
    let estadoDuranteLaSubida: string | undefined;
    const subirOriginal = canal.subir.bind(canal);
    canal.subir = async (archivo) => {
      const [envio] = await rcofs.delDia(AYER);
      estadoDuranteLaSubida = envio?.estado;
      return subirOriginal(archivo);
    };

    await servicio().enviarElDiaPendiente();

    // Antes la fila recién se guardaba DESPUÉS de subir: un corte en el medio
    // dejaba al SII con un reporte del que el sistema no sabía nada.
    expect(estadoDuranteLaSubida).toBe('enviando');
  });

  /**
   * La subida falla y el proceso SIGUE VIVO (un 500, un rechazo, un timeout
   * que sí devuelve el control): eso se sabe en el acto, así que la reserva se
   * cierra en el acto.
   *
   * Antes no había catch: la fila quedaba 'enviando' y el día bloqueado por el
   * atajo de "ya estaba" durante los 90 minutos de gracia. Con el cron a los
   * :15 de cada hora, una subida que fallaba pasadas las ~21:45 no se
   * recuperaba nunca — la gracia vencía a las 23:45, la corrida de las 23:15
   * todavía veía 'enviando' y la de las 00:15 ya calculaba otro día.
   */
  it('una subida que falla no espera la gracia: la corrida siguiente reenvía con la secuencia 2', async () => {
    await boletaDeAyer(1);
    canal.subir = async (archivo) => {
      canal.subidas.push(archivo);
      throw new Error('el SII contestó 500');
    };

    await expect(servicio().enviarElDiaPendiente()).rejects.toThrow('500');
    expect(canal.subidas).toHaveLength(1);
    const [cerrada] = await rcofs.delDia(AYER);
    expect(cerrada.estado).toBe('rechazado');

    // Sin esperar nada: la corrida siguiente ya reenvía el MISMO día con la
    // secuencia siguiente, que para el SII reemplaza al anterior si es que
    // había llegado.
    canal.subir = async (archivo) => {
      canal.subidas.push(archivo);
      return '9999999999';
    };
    const reenvio = await servicio().enviarElDiaPendiente();
    expect(reenvio).toEqual({ dia: AYER, resultado: 'enviado' });
    const envios = await rcofs.delDia(AYER);
    expect(envios).toHaveLength(2);
    expect(envios[1].secuencia).toBe(2);
    expect(canal.subidas[1].xml).toContain('<SecEnvio>2</SecEnvio>');
  });

  it('el proceso que MUERE entre subir y anotar sigue cubierto por la gracia', async () => {
    // Un crash de verdad no ejecuta ningún catch: lo único que queda es la
    // reserva 'enviando' sin track, tal cual la dejó el proceso muerto.
    await boletaDeAyer(1);
    await rcofs.guardar(RcofEnvio.crear({ dia: AYER, secuencia: 1, xml: '<x/>', enviadoEn: AHORA }));

    // La corrida siguiente NO vuelve a subir a ciegas el mismo día con la
    // misma secuencia: la reserva dice que eso pudo haber llegado.
    const reintento = await servicio().enviarElDiaPendiente();
    expect(reintento.resultado).toBe('ya_estaba');
    expect(canal.subidas).toHaveLength(0);

    // Pasada la gracia, el veredicto lo da por perdido...
    const despues = new Date(AHORA.getTime() + 2 * 60 * 60 * 1000);
    await servicio(() => despues).consultarVeredictos();
    const [perdido] = await rcofs.delDia(AYER);
    expect(perdido.estado).toBe('rechazado');

    // ...y el día se reenvía con la SECUENCIA SIGUIENTE, que para el SII es
    // el reenvío corregido — reemplaza, no duplica.
    const reenvio = await servicio(() => despues).enviarElDiaPendiente();
    expect(reenvio.resultado).toBe('enviado');
    const envios = await rcofs.delDia(AYER);
    expect(envios).toHaveLength(2);
    expect(envios[1].secuencia).toBe(2);
    expect(canal.subidas[0].xml).toContain('<SecEnvio>2</SecEnvio>');
  });

  /**
   * EL DÍA QUE LA MEDIANOCHE SE LLEVABA PUESTO.
   *
   * `enviarElDiaPendiente` apuntaba SOLO a ayer. Si el envío del día D quedaba
   * sin cerrar y la gracia recién vencía pasada la medianoche, la corrida que
   * lo daba por perdido ya calculaba dia = D+1: el reporte de D no se
   * reenviaba NUNCA y quedaba solo un logger.error.
   */
  it('el día de anteayer que quedó sin cerrar se reenvía, aunque ya no sea "ayer"', async () => {
    // El día D quedó rechazado (su intento se cerró) y nadie lo reenvió.
    const anteayer = '2026-08-12';
    const fallido = RcofEnvio.crear({
      dia: anteayer,
      secuencia: 1,
      xml: '<x/>',
      enviadoEn: new Date('2026-08-13T22:15:00Z'),
    });
    fallido.darPorPerdido('la subida terminó con error', new Date('2026-08-13T22:15:00Z'));
    await rcofs.guardar(fallido);

    // La corrida de hoy va a buscarlo a él, no a ayer: primero el más viejo.
    const resultado = await servicio().enviarElDiaPendiente();

    expect(resultado).toEqual({ dia: anteayer, resultado: 'enviado' });
    expect(canal.subidas[0].nombre).toContain(anteayer);
    expect(canal.subidas[0].xml).toContain('<SecEnvio>2</SecEnvio>');

    // Y una vez saldado, la corrida siguiente vuelve a ocuparse de ayer.
    const siguiente = await servicio().enviarElDiaPendiente();
    expect(siguiente).toEqual({ dia: AYER, resultado: 'enviado' });
  });

  /**
   * EL DÍA QUE EL SII RECHAZA SIEMPRE.
   *
   * Un rechazo del SII sale del archivo mismo: reenviarlo con la secuencia
   * siguiente produce el mismo rechazo. Sin tope, el primer negocio real en
   * emisión propia mandó el reporte de un mismo día nueve veces, una por hora,
   * y como era el día pendiente más viejo, el de ayer no salía nunca.
   */
  async function rechazadosPorElSii(dia: string, cuantos: number): Promise<void> {
    for (let secuencia = 1; secuencia <= cuantos; secuencia += 1) {
      const envio = RcofEnvio.crear({ dia, secuencia, xml: '<x/>', enviadoEn: new Date('2026-08-13T20:15:00Z') });
      envio.marcarEnviado(`track-${secuencia}`, new Date('2026-08-13T20:15:00Z'));
      envio.rechazar('rechazado: la carátula está mal', new Date('2026-08-13T21:15:00Z'));
      await rcofs.guardar(envio);
    }
  }

  it('tras tres rechazos del SII el día se deja, y el de ayer sale igual', async () => {
    const anteayer = '2026-08-12';
    await rechazadosPorElSii(anteayer, 3);

    const resultado = await servicio().enviarElDiaPendiente();

    expect(resultado).toEqual({ dia: AYER, resultado: 'enviado' });
    expect(await rcofs.delDia(anteayer)).toHaveLength(3);
  });

  it('con menos rechazos que el tope, el día se sigue reenviando', async () => {
    const anteayer = '2026-08-12';
    await rechazadosPorElSii(anteayer, 2);

    const resultado = await servicio().enviarElDiaPendiente();

    expect(resultado).toEqual({ dia: anteayer, resultado: 'enviado' });
    expect(canal.subidas[0].xml).toContain('<SecEnvio>3</SecEnvio>');
  });

  it('las subidas perdidas no cuentan como rechazos del SII: esas sí se arreglan reenviando', async () => {
    const anteayer = '2026-08-12';
    for (let secuencia = 1; secuencia <= 3; secuencia += 1) {
      const perdido = RcofEnvio.crear({ dia: anteayer, secuencia, xml: '<x/>', enviadoEn: new Date('2026-08-13T20:15:00Z') });
      perdido.darPorPerdido('la subida terminó con error', new Date('2026-08-13T20:15:00Z'));
      await rcofs.guardar(perdido);
    }

    const resultado = await servicio().enviarElDiaPendiente();

    expect(resultado).toEqual({ dia: anteayer, resultado: 'enviado' });
    expect(canal.subidas[0].xml).toContain('<SecEnvio>4</SecEnvio>');
  });

  it('el rechazo que llega al tope se avisa una vez, con el motivo del SII', async () => {
    await rechazadosPorElSii('2026-08-12', 2);
    await boletaDeAyer(1);
    const servicioConLog = servicio();
    const errores: string[] = [];
    (servicioConLog as unknown as { logger: { error: (m: string) => void } }).logger.error = (m: string) => {
      errores.push(m);
    };
    // Un tercer envío de anteayer, en vuelo, que el SII va a rechazar.
    const tercero = RcofEnvio.crear({ dia: '2026-08-12', secuencia: 3, xml: '<x/>', enviadoEn: new Date('2026-08-13T22:15:00Z') });
    tercero.marcarEnviado('track-3', new Date('2026-08-13T22:15:00Z'));
    await rcofs.guardar(tercero);
    canal.estadoQueContesta = 'RCT';

    await servicioConLog.consultarVeredictos();

    expect(errores.filter((m) => m.includes('No se reenvía más'))).toHaveLength(1);
    expect(errores.join('\n')).toContain('la carátula está mal');
  });

  it('un negocio recién configurado NO declara de golpe una semana de días que nunca fueron suyos', async () => {
    // Sin intentos previos, los días anteriores a ayer no existen para el lazo.
    const resultado = await servicio().enviarElDiaPendiente();

    expect(resultado).toEqual({ dia: AYER, resultado: 'enviado' });
    expect(canal.subidas).toHaveLength(1);
  });

  it('dos corridas encimadas suben UNA vez: la reserva del día es el árbitro', async () => {
    await boletaDeAyer(1);
    // La primera subida se queda colgada hasta que el test la suelte: la
    // segunda corrida entra justo en esa ventana.
    let soltarSubida!: () => void;
    const subidaLenta = new Promise<void>((resolve) => (soltarSubida = resolve));
    const subirOriginal = canal.subir.bind(canal);
    canal.subir = async (archivo) => {
      const track = await subirOriginal(archivo);
      await subidaLenta;
      return track;
    };

    const primera = servicio().enviarElDiaPendiente();
    const segunda = await servicio().enviarElDiaPendiente();
    soltarSubida();
    const resultadoPrimera = await primera;

    // El que pierde la carrera no sube NADA: antes los dos pasaban el chequeo
    // de "ya estaba" (leído antes de subir) y el SII recibía el mismo día dos
    // veces con la misma secuencia.
    expect(segunda.resultado).toBe('ya_estaba');
    expect(resultadoPrimera.resultado).toBe('enviado');
    expect(canal.subidas).toHaveLength(1);
    expect(await rcofs.delDia(AYER)).toHaveLength(1);
  });
});
