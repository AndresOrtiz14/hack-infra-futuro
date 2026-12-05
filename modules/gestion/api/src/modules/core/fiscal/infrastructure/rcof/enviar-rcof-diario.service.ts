import { Injectable, Logger } from '@nestjs/common';
import { diaChileno } from '@shared/domain/dia-chileno';
import { DocumentoTributarioRepository } from '../../domain/repositories/documento-tributario.repository';
import { RcofEnvioRepository } from '../../domain/repositories/rcof-envio.repository';
import { FolioAnuladoRepository } from '../../domain/repositories/folio-anulado.repository';
import type { FolioAnulado } from '../../domain/repositories/folio-anulado.repository';
import { CertificadoRepository } from '../../domain/repositories/certificado.repository';
import { AlmacenFirmaPort } from '../../domain/ports/almacen-firma.port';
import { DatosEmisorPort } from '../../domain/ports/datos-emisor.port';
import { AmbienteDeEmisionPort } from '../../domain/ports/ambiente-de-emision.port';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { RcofEnvio } from '../../domain/entities/rcof-envio.entity';
import { credencialesParaFirmar } from '../sii/propio/credenciales-del-certificado';
import { CredencialesDeFirma, firmarElementoEnvuelto } from '../sii/propio/xmldsig.firmador';
import {
  construirDocumentoConsumoFolios,
  envolverConsumoFolios,
  identificadorDelConsumo,
  resumirFolios,
  resumenSinVentas,
  ResumenDelTipo,
  TipoDelResumen,
  ESPACIOS_DE_NOMBRES_DEL_CONSUMO,
} from '../sii/propio/rcof-xml.builder';
import {
  obtenerTokenDeFactura,
  servidorDeFactura,
  AmbienteDeFactura,
} from '../sii/propio/autenticacion-factura-sii';
import { subirArchivoAlSii, consultarEstadoDelEnvio, LOS_ESTADOS } from '../sii/propio/upload-factura-sii';

/**
 * EL LAZO DIARIO DEL RESUMEN DE VENTAS (RCOF), PARA EL CANAL PROPIO.
 *
 * Quien emite boletas le debe al SII un reporte por CADA día: cuántas boletas,
 * qué folios, cuánta plata. Sin ese reporte no hay certificación aunque las
 * boletas salgan perfectas, y en régimen es una obligación diaria — incluidos
 * los días SIN ventas, que se declaran en cero.
 *
 * Este servicio corre en dos pasos, los dos idempotentes, los dos por tenant
 * (el cron abre el scope):
 *
 *   1. `enviarElDiaPendiente`: arma, firma y sube el reporte de AYER (día
 *      chileno) si ese día no tiene ya un envío en vuelo o aceptado.
 *   2. `consultarVeredictos`: pregunta por los enviados sin veredicto y los
 *      resuelve. Un rechazo deja el día listo para reenviarse con la
 *      secuencia siguiente en la corrida que viene.
 *
 * DOS DECISIONES QUE NO SON OBVIAS:
 *
 * - El reporte se arma DESDE LOS FOLIOS REALES del día (`resumirFolios`), no
 *   desde totales precalculados: así los rangos, los conteos y las sumas no
 *   pueden descuadrar entre sí por construcción.
 * - La anulación del local (nota de crédito) NO es un folio anulado: el bloque
 *   de tipo 61 la declara como lo que es. `FoliosAnulados` es para folios
 *   quemados sin uso, que hoy no registramos — va vacío, no inventado. Es el
 *   error más común de la industria y el que descuadra el reporte a diario.
 *
 * El canal al SII entra inyectado para que el spec pruebe el lazo completo sin
 * red; el default es el canal real de `sii/propio`.
 */
export interface CanalDeFacturaSii {
  token(credenciales: CredencialesDeFirma, ambiente: AmbienteDeFactura): Promise<string>;
  subir(
    archivo: { nombre: string; xml: string },
    identidad: { rutEmpresa: string; rutFirmante: string },
    token: string,
    ambiente: AmbienteDeFactura,
  ): Promise<string>;
  consultar(
    rutEmpresa: string,
    trackId: string,
    token: string,
    ambiente: AmbienteDeFactura,
  ): Promise<{ estado: string; glosa: string | null }>;
}

const CANAL_REAL: CanalDeFacturaSii = {
  token: obtenerTokenDeFactura,
  subir: subirArchivoAlSii,
  consultar: consultarEstadoDelEnvio,
};

/** Los tipos que entran al resumen. Las facturas (33/34) NO: el RCOF es de boletas. */
const TIPOS_DEL_RESUMEN: TipoDelResumen[] = [39, 41, 61];

/**
 * Cuántos minutos puede quedarse una fila en 'enviando' antes de darla por
 * perdida (`FISCAL_RCOF_GRACIA_MIN`). Una fila así es un proceso que murió (o
 * un timeout) entre subir y anotar el track: pasada la gracia se cierra como
 * rechazada y el día se reenvía con la secuencia siguiente — si el SII sí lo
 * había recibido, esa secuencia lo reemplaza en vez de duplicarlo. Más larga
 * que la corrida horaria del cron para no pisar un envío que sigue en curso.
 */
export const GRACIA_ENVIANDO_MIN_POR_DEFECTO = 90;

const UN_DIA_MS = 24 * 60 * 60 * 1000;

/**
 * Cuántos días hacia atrás se buscan reportes pendientes (`FISCAL_RCOF_DIAS_ATRAS`).
 *
 * `enviarElDiaPendiente` apuntaba SOLO a ayer, y eso hacía que un día se
 * perdiera para siempre: si la subida del día D fallaba en la corrida de las
 * 22:15 del día D+1, la gracia recién vencía a las 23:45, la corrida de las
 * 23:15 todavía veía la fila 'enviando' y la de las 00:15 ya calculaba otro
 * día. El reporte de D no volvía a intentarse nunca y quedaba solo un
 * `logger.error`. Ahora la corrida busca el día pendiente MÁS VIEJO de esta
 * ventana, así que la medianoche ya no se lleva nada por delante.
 */
export const DIAS_ATRAS_RCOF_POR_DEFECTO = 7;

/**
 * Cuántos rechazos DEL SII aguanta un día antes de dejar de reenviarlo
 * (`FISCAL_RCOF_MAX_RECHAZOS`).
 *
 * Un rechazo del SII ("la carátula está mal", "el esquema no valida") sale del
 * archivo mismo, y reenviarlo con la secuencia siguiente produce el mismo
 * rechazo. Sin tope, el primer negocio real en emisión propia mandó el reporte
 * de un mismo día nueve veces seguidas, una por hora; y como era el día
 * pendiente más viejo, el de ayer no salía nunca.
 *
 * Las subidas PERDIDAS no cuentan (se reconocen porque no tienen número de
 * seguimiento): esas no son un juicio del SII sobre el archivo, y reenviar sí
 * las arregla.
 */
export const MAX_RECHAZOS_RCOF_POR_DEFECTO = 3;

function maxRechazosDelSii(): number {
  const valor = Number(process.env.FISCAL_RCOF_MAX_RECHAZOS ?? MAX_RECHAZOS_RCOF_POR_DEFECTO);
  return Number.isInteger(valor) && valor >= 1 ? valor : MAX_RECHAZOS_RCOF_POR_DEFECTO;
}

/** Los rechazos que dio el SII: los que llegaron a tener número de seguimiento. */
function rechazosDelSii(envios: readonly RcofEnvio[]): number {
  return envios.filter((e) => e.estado === 'rechazado' && e.trackId !== null).length;
}

/** El fallo de un índice único de Postgres, con el ojo en `UQ_rcof_en_vuelo_por_dia`. */
function esChoqueDeUnico(error: unknown): boolean {
  const codigo = (error as { code?: string; driverError?: { code?: string } });
  return codigo?.code === '23505' || codigo?.driverError?.code === '23505';
}

@Injectable()
export class EnviarRcofDiarioService {
  private readonly logger = new Logger(EnviarRcofDiarioService.name);

  constructor(
    private readonly documentos: DocumentoTributarioRepository,
    private readonly rcofs: RcofEnvioRepository,
    private readonly certificados: CertificadoRepository,
    private readonly almacenFirma: AlmacenFirmaPort,
    private readonly datosEmisor: DatosEmisorPort,
    private readonly ambiente: AmbienteDeEmisionPort,
    private readonly foliosAnulados: FolioAnuladoRepository,
    private readonly canal: CanalDeFacturaSii = CANAL_REAL,
    /** Inyectable para que los specs fijen el reloj. */
    private readonly ahora: () => Date = () => new Date(),
  ) {}

  /**
   * Paso 1: el reporte del día pendiente MÁS VIEJO, si ese día no está ya en
   * vuelo o aceptado. Lo normal es que sea ayer; los anteriores solo aparecen
   * cuando un intento previo quedó sin cerrar.
   */
  async enviarElDiaPendiente(): Promise<{ dia: string; resultado: 'enviado' | 'ya_estaba' | 'sin_firma' }> {
    const momento = this.ahora();
    const ayer = diaChileno(new Date(momento.getTime() - UN_DIA_MS));

    const pendiente = await this.diaPendienteMasViejo(momento, ayer);
    if (pendiente === null) {
      return { dia: ayer, resultado: 'ya_estaba' };
    }
    const { dia, previos } = pendiente;
    const secuencia = previos.length === 0 ? 1 : Math.max(...previos.map((e) => e.secuencia)) + 1;

    const certificado = await this.certificados.vigente(momento);
    if (!certificado) {
      // Sin certificado no se firma nada. No es un error del lazo: es un
      // negocio a medio configurar, y el cron lo reintenta solo.
      this.logger.warn(`RCOF ${dia}: sin certificado vigente, se reintenta en la próxima corrida`);
      return { dia, resultado: 'sin_firma' };
    }
    const firma = await this.almacenFirma.obtenerCredenciales(certificado);
    const credenciales = credencialesParaFirmar(firma.pfx, firma.password);
    const emisor = await this.datosEmisor.obtenerEmisor();

    const documentos = (await this.documentos.conFolioDelDiaChileno(dia)).filter((d) =>
      TIPOS_DEL_RESUMEN.includes(d.tipoDte.codigo as TipoDelResumen),
    );
    const anulados = await this.foliosAnulados.delDiaChileno(dia);
    const resumenes = this.resumir(documentos, anulados);

    const id = identificadorDelConsumo(emisor.rut, dia, momento);
    const documento = construirDocumentoConsumoFolios({
      rutEmisor: emisor.rut,
      rutEnvia: firma.rutTitular,
      fechaResolucion: emisor.fechaResolucion,
      numeroResolucion: emisor.numeroResolucion,
      dia,
      secuenciaDeEnvio: secuencia,
      momento,
      id,
      resumenes,
    });
    const xml = envolverConsumoFolios(
      documento,
      firmarElementoEnvuelto(documento, id, credenciales, ESPACIOS_DE_NOMBRES_DEL_CONSUMO),
    );

    const servidor = servidorDeFactura(this.ambiente.actual());
    // El token se pide ANTES de reservar: autenticarse no envía nada, y si
    // falla acá no queda ninguna reserva colgada que esperar de gracia.
    const token = await this.canal.token(credenciales, servidor);

    // EL ENVÍO SE ANOTA ANTES DE VIAJAR (P4+P5). La fila nace 'enviando' y
    // recién después se sube el archivo: un corte entre las dos cosas deja la
    // reserva como rastro ("esto PUDO haber llegado") en vez de dejar al SII
    // con un reporte que el sistema no anotó y que la corrida siguiente
    // repetiría con la misma secuencia. El índice único de "en vuelo" hace de
    // árbitro: si otro proceso reservó el día primero, este INSERT falla y
    // acá no se sube nada.
    const envio = RcofEnvio.crear({ dia, secuencia, xml, enviadoEn: momento });
    try {
      await this.rcofs.guardar(envio);
    } catch (error) {
      if (esChoqueDeUnico(error)) {
        this.logger.log(`RCOF ${dia}: otro proceso reservó el día primero, no se sube nada`);
        return { dia, resultado: 'ya_estaba' };
      }
      throw error;
    }

    let trackId: string;
    try {
      trackId = await this.canal.subir(
        { nombre: `RCOF_${emisor.rut.replace(/\./g, '')}_${dia}_${secuencia}.xml`, xml },
        { rutEmpresa: emisor.rut, rutFirmante: firma.rutTitular },
        token,
        servidor,
      );
    } catch (error) {
      // LA SUBIDA TERMINÓ MAL Y ACÁ YA SE SABE: la reserva se cierra en el
      // acto en vez de quedarse 'enviando' a esperar la gracia.
      //
      // Antes no había catch, así que cualquier fallo —un 500, un rechazo, un
      // timeout— dejaba la fila 'enviando' y el día bloqueado por el atajo de
      // "ya estaba" durante los 90 minutos de gracia. Con el cron a los :15 de
      // cada hora, una subida que fallaba pasadas las ~21:45 no se recuperaba
      // NUNCA: la gracia vencía a las 23:45, la corrida de las 23:15 todavía
      // veía 'enviando' y la de las 00:15 ya calculaba otro día.
      //
      // Cerrarla como perdida es seguro AUNQUE el archivo sí hubiera llegado:
      // el reenvío va con la SECUENCIA SIGUIENTE, que para el SII es el
      // reenvío corregido y reemplaza al anterior en vez de duplicarlo. La
      // gracia queda para lo único que no pasa por acá: el proceso que muere
      // y no llega a ejecutar ningún catch.
      envio.darPorPerdido(
        `la subida terminó con error: ${error instanceof Error ? error.message : String(error)}`,
        momento,
      );
      await this.rcofs.guardar(envio);
      this.logger.error(
        `RCOF ${dia} (secuencia ${secuencia}): falló la subida — el día se reenviará con la secuencia siguiente`,
        error instanceof Error ? error.stack : error,
      );
      throw error;
    }

    envio.marcarEnviado(trackId, momento);
    await this.rcofs.guardar(envio);
    this.logger.log(`RCOF ${dia} (secuencia ${secuencia}): enviado, track ${trackId}`);
    return { dia, resultado: 'enviado' };
  }

  /**
   * EL DÍA MÁS VIEJO QUE TODAVÍA LE DEBEMOS AL SII, no "ayer" y punto.
   *
   * Apuntar solo a ayer hacía que un día se perdiera para siempre en cuanto su
   * envío quedaba sin cerrar más allá de la medianoche (ver el comentario de
   * `DIAS_ATRAS_RCOF_POR_DEFECTO`). Se recorre la ventana del más viejo al más
   * nuevo y se devuelve el primero que no tenga un envío en vuelo ni aceptado.
   *
   * UN DÍA ANTERIOR A AYER SOLO CUENTA SI YA SE HABÍA INTENTADO: sin ese
   * filtro, un negocio recién configurado declararía de golpe una semana de
   * días que nunca fueron suyos. Ayer siempre entra, con o sin intentos
   * previos: es la obligación diaria, incluso sin ventas.
   */
  private async diaPendienteMasViejo(
    momento: Date,
    ayer: string,
  ): Promise<{ dia: string; previos: RcofEnvio[] } | null> {
    const ventana = Number(process.env.FISCAL_RCOF_DIAS_ATRAS ?? DIAS_ATRAS_RCOF_POR_DEFECTO);
    for (let atras = Math.max(1, ventana); atras >= 1; atras -= 1) {
      const dia = diaChileno(new Date(momento.getTime() - atras * UN_DIA_MS));
      const previos = await this.rcofs.delDia(dia);
      // 'enviando' también cuenta como en vuelo: es la reserva de otro proceso
      // (o de un intento que murió — ese lo resuelve `consultarVeredictos`
      // pasada la gracia, dándolo por perdido para reenviar con la secuencia
      // siguiente). Este chequeo es solo el atajo barato: la garantía real es
      // el índice único, que ataja al que pierde la carrera en el INSERT.
      if (previos.some((e) => e.estado === 'aceptado' || e.estado === 'enviado' || e.estado === 'enviando')) {
        continue;
      }
      // UN DÍA QUE EL SII YA RECHAZÓ VARIAS VECES SE DEJA, y se sigue con el
      // siguiente: reenviarlo produce el mismo rechazo, y siendo el más viejo
      // tapaba a todos los que venían detrás.
      if (rechazosDelSii(previos) >= maxRechazosDelSii()) {
        continue;
      }
      if (previos.length === 0 && dia !== ayer) {
        continue;
      }
      return { dia, previos };
    }
    return null;
  }

  /** Paso 2: los veredictos de lo que está en vuelo. */
  async consultarVeredictos(): Promise<number> {
    const momento = this.ahora();

    // LAS RESERVAS QUE QUEDARON COLGADAS: un proceso que murió (o un timeout)
    // entre subir y anotar el track deja la fila 'enviando' sin número de
    // seguimiento, y sin número no hay a quién preguntarle el veredicto.
    // Pasada la gracia se dan por perdidas: el día se reenvía con la
    // secuencia siguiente, que si el SII sí había recibido el archivo lo
    // REEMPLAZA (mecanismo normal de corrección) en vez de duplicarlo.
    const gracia = Number(process.env.FISCAL_RCOF_GRACIA_MIN ?? GRACIA_ENVIANDO_MIN_POR_DEFECTO);
    const atascados = await this.rcofs.atascadosEnEnvio(new Date(momento.getTime() - gracia * 60_000));
    for (const perdido of atascados) {
      perdido.darPorPerdido(
        `subida sin respuesta registrada tras ${gracia} min: se reenvía con la secuencia siguiente`,
        momento,
      );
      await this.rcofs.guardar(perdido);
      this.logger.error(
        `RCOF ${perdido.dia} (secuencia ${perdido.secuencia}): quedó 'enviando' sin track por más de ${gracia} min — se da por perdido y el día se reenviará con la secuencia siguiente`,
      );
    }

    const pendientes = await this.rcofs.pendientesDeVeredicto();
    if (pendientes.length === 0) {
      return 0;
    }
    const certificado = await this.certificados.vigente(momento);
    if (!certificado) {
      return 0;
    }
    const firma = await this.almacenFirma.obtenerCredenciales(certificado);
    const credenciales = credencialesParaFirmar(firma.pfx, firma.password);
    const emisor = await this.datosEmisor.obtenerEmisor();
    const servidor = servidorDeFactura(this.ambiente.actual());
    const token = await this.canal.token(credenciales, servidor);

    let resueltos = 0;
    for (const envio of pendientes) {
      // Un 'enviado' siempre tiene track (lo escribió `marcarEnviado`).
      const estado = await this.canal.consultar(emisor.rut, envio.trackId as string, token, servidor);
      const glosa = LOS_ESTADOS[estado.estado] ?? estado.glosa ?? estado.estado;
      if (estado.estado === 'EPR') {
        envio.aceptar(glosa, momento);
      } else if (['RSC', 'RCT', 'RFR'].includes(estado.estado)) {
        // Rechazado: queda anotado con su motivo, y el día vuelve a enviarse
        // con la secuencia siguiente en la próxima corrida del paso 1.
        envio.rechazar(glosa, momento);
        this.logger.error(`RCOF ${envio.dia} rechazado por el SII: ${glosa}`);
      } else {
        continue; // Sigue en proceso: se vuelve a preguntar después.
      }
      await this.rcofs.guardar(envio);
      resueltos += 1;
      if (envio.estado === 'rechazado' && rechazosDelSii(await this.rcofs.delDia(envio.dia)) >= maxRechazosDelSii()) {
        this.logger.error(
          `RCOF ${envio.dia}: el SII lo rechazó ${maxRechazosDelSii()} veces (${glosa}). No se reenvía más solo: reenviarlo produce el mismo rechazo, hay que revisar los datos del emisor antes.`,
        );
      }
    }
    return resueltos;
  }

  /**
   * Un bloque por tipo con movimiento, armado desde los folios reales. Los
   * anulados son los folios QUEMADOS SIN USO (hoy, por reemisión) — una nota
   * de crédito NO va ahí, va en su propio bloque de tipo 61. Un día sin
   * NINGÚN movimiento igual se declara: boletas afectas en cero, que es lo
   * que el SII espera de un emisor sin ventas.
   */
  private resumir(documentos: DocumentoTributario[], anulados: FolioAnulado[]): ResumenDelTipo[] {
    const resumenes: ResumenDelTipo[] = [];
    for (const tipo of TIPOS_DEL_RESUMEN) {
      const delTipo = documentos.filter((d) => d.tipoDte.codigo === tipo);
      const anuladosDelTipo = anulados.filter((a) => a.tipoDte === tipo);
      if (delTipo.length === 0 && anuladosDelTipo.length === 0) {
        continue;
      }
      const suma = (saca: (d: DocumentoTributario) => number) =>
        delTipo.reduce((total, d) => total + saca(d), 0);
      const iva = suma((d) => d.datosOrigen.totales.iva);
      const neto = suma((d) => d.datosOrigen.totales.neto);
      const exento = suma((d) => d.datosOrigen.totales.exento);
      resumenes.push(
        resumirFolios({
          tipoDocumento: tipo,
          foliosEmitidos: delTipo.map((d) => d.folio!.valor),
          foliosAnulados: anuladosDelTipo.map((a) => a.folio),
          montoNeto: neto > 0 ? neto : undefined,
          montoIva: iva > 0 ? iva : undefined,
          tasaIva: iva > 0 ? 19 : undefined,
          montoExento: exento > 0 ? exento : undefined,
          montoTotal: suma((d) => d.datosOrigen.totales.total),
        }),
      );
    }
    return resumenes.length > 0 ? resumenes : [resumenSinVentas(39)];
  }
}
