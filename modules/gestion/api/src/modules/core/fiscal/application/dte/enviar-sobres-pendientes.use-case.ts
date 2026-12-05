import { Logger } from '@nestjs/common';
import { EnvioEnDuda } from '../../domain/events/envio-en-duda.event';
import { EnvioAlSiiDetenido } from '../../domain/events/envio-al-sii-detenido.event';
import { EventPublisher } from '@shared/application/event-publisher';
import { DocumentoTributarioRepository } from '../../domain/repositories/documento-tributario.repository';
import { SobreEnvioRepository } from '../../domain/repositories/sobre-envio.repository';
import { CafRepository } from '../../domain/repositories/caf.repository';
import { CertificadoRepository } from '../../domain/repositories/certificado.repository';
import { EmisorDtePort, DocumentoParaSobre } from '../../domain/ports/emisor-dte.port';
import { AlmacenFirmaPort, CredencialesFirma } from '../../domain/ports/almacen-firma.port';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { SobreEnvio, TipoSobre } from '../../domain/entities/sobre-envio.entity';
import { TrackId } from '../../domain/value-objects/track-id.vo';
import {
  CafDeOtroRutAlTimbrarException,
  EnvioLimitadoPorElSiiException,
  EnvioSinRespuestaDelSiiException,
  SiiNoDisponibleException,
} from '../../fiscal.exceptions';

/**
 * Techos LEGALES de DTE por sobre (RN-14 de fiscal): el schema del SII admite
 * hasta 500 boletas por EnvioBOLETA y 2.000 documentos por EnvioDTE. La
 * política configurable de abajo puede pedir sobres más chicos (SimpleAPI
 * recomienda ≤100 boletas por envío), nunca más grandes.
 */
export const LIMITE_SOBRE_BOLETA = 500;
export const LIMITE_SOBRE_OTROS = 2000;

/**
 * Plazo legal de envío de una boleta al SII: máximo 1 hora desde su generación
 * (Res. Ex. SII N° 74/2020). Pasado esto sin enviar, se loguea error — y se
 * sigue intentando: tarde es mejor que nunca.
 */
export const PLAZO_LEGAL_BOLETA_MIN = 60;

/**
 * Cuánto puede esperar una factura, nota o guía sin salir antes de avisarle al
 * dueño (R2.6 del repaso fiscal). No hay un plazo en horas como el de la
 * boleta: la regla del SII es que el documento llegue antes de entregarlo al
 * receptor. Salen apenas existen (ventana 0), así que un día entero sin salir
 * es que algo de este lado las frena (el certificado o los folios), y un día
 * es lo que el contador tolera antes de que el documento le falte en el mes.
 * Es un plazo nuestro, no legal.
 */
export const PLAZO_AVISO_OTROS_MIN = 24 * 60;

/**
 * Política de armado de sobres. Un grupo se "flushea" (se envía) cuando junta
 * `max*PorSobre` documentos O cuando el más viejo lleva `ventana*Min` minutos
 * timbrado — lo que pase primero. Ventana 0 = enviar apenas exista algo (el
 * default para facturas/NC/ND: legalmente deben llegar al SII antes de
 * entregarse al receptor, y su volumen no justifica acumular).
 */
export interface PoliticaSobres {
  maxBoletasPorSobre: number;
  maxOtrosPorSobre: number;
  ventanaBoletasMin: number;
  ventanaOtrosMin: number;
  /** A cuántos minutos del envío se agenda la PRIMERA consulta de veredicto del sobre. */
  primeraConsultaMin: number;
}

export const POLITICA_SOBRES_POR_DEFECTO: PoliticaSobres = {
  maxBoletasPorSobre: 100,
  maxOtrosPorSobre: LIMITE_SOBRE_OTROS,
  ventanaBoletasMin: 30,
  ventanaOtrosMin: 0,
  primeraConsultaMin: 10,
};

/** Construye la política desde env (FISCAL_SOBRE_MAX_*, FISCAL_VENTANA_*), acotada a los techos legales. */
export function politicaSobresDesdeEnv(env: NodeJS.ProcessEnv = process.env): PoliticaSobres {
  const numero = (valor: string | undefined, porDefecto: number) => {
    const parseado = Number(valor);
    return Number.isFinite(parseado) && parseado >= 0 ? parseado : porDefecto;
  };
  return {
    maxBoletasPorSobre: Math.min(
      Math.max(1, numero(env.FISCAL_SOBRE_MAX_BOLETAS, POLITICA_SOBRES_POR_DEFECTO.maxBoletasPorSobre)),
      LIMITE_SOBRE_BOLETA,
    ),
    maxOtrosPorSobre: Math.min(
      Math.max(1, numero(env.FISCAL_SOBRE_MAX_OTROS, POLITICA_SOBRES_POR_DEFECTO.maxOtrosPorSobre)),
      LIMITE_SOBRE_OTROS,
    ),
    ventanaBoletasMin: numero(env.FISCAL_VENTANA_BOLETAS_MIN, POLITICA_SOBRES_POR_DEFECTO.ventanaBoletasMin),
    ventanaOtrosMin: numero(env.FISCAL_VENTANA_OTROS_MIN, POLITICA_SOBRES_POR_DEFECTO.ventanaOtrosMin),
    primeraConsultaMin: numero(env.FISCAL_CONSULTA_PRIMERA_MIN, POLITICA_SOBRES_POR_DEFECTO.primeraConsultaMin),
  };
}

/**
 * Cuántos minutos puede quedarse un sobre en 'enviando' antes de considerarlo
 * un envío EN DUDA (`FISCAL_SOBRE_GRACIA_MIN`). Un sobre así es un proceso que
 * murió entre subir el archivo y anotar la respuesta: puede que el SII lo haya
 * recibido y puede que no. Más largo que la corrida del cron para no marcar
 * como dudoso un envío que sigue en curso.
 */
export const GRACIA_SOBRE_ENVIANDO_MIN_POR_DEFECTO = 15;

/**
 * CUANDO EL SII NO RECIBE UN DOCUMENTO, EL PRÓXIMO INTENTO ESPERA (F4.5 del
 * ciclo fiscal). Antes se reintentaba cada minuto para siempre. La espera
 * crece con los intentos que lleva el documento: 1, 5, 15 y después 60
 * minutos, que es el tope. Vale para la subida rechazada y para el sobre
 * entero rechazado (F4.7).
 */
export const ESPERAS_TRAS_UN_RECHAZO_MIN = [1, 5, 15, 60] as const;

/** Con el 405 (demasiadas peticiones) se espera esto, sin contar el intento: el documento no tiene la culpa. */
export const ESPERA_SI_EL_SII_PIDE_CALMA_MIN = 15;

/** Al llegar a estos intentos se le avisa al administrador, una vez. */
export const INTENTOS_PARA_AVISAR = 4;

/**
 * SI EL SII ESTÁ CAÍDO, SE VUELVE A PROBAR AL MINUTO (R1.1 del repaso fiscal):
 * no salió ningún documento, así que no se cuenta el intento ni crece la
 * espera. Antes la caída contaba como rechazo y la espera llegaba a 60
 * minutos: con el SII caído 22 minutos, la boleta salía a los 82.
 */
export const ESPERA_SI_EL_SII_NO_ESTA_MIN = 1;

/**
 * Cuántos minutos de atraso, contados desde que el documento debió salir (su
 * timbre más la ventana del sobre), aguanta una caída antes de avisarle al
 * dueño. Una caída corta no lo molesta.
 */
export const MINUTOS_DE_CAIDA_PARA_AVISAR = 15;

/**
 * SI LA CAÍDA SE ALARGA, SE PRUEBA CADA 5 MINUTOS (R2.8 del repaso fiscal).
 * Con el SII sin contestar, pedir el token espera hasta 30 segundos por
 * negocio, y el cron pasa por todos los negocios en fila: una caída larga
 * atrasaba la vuelta de todos. Pasados `MINUTOS_DE_CAIDA_PARA_AVISAR` de
 * atraso del documento más viejo del sobre (el mismo momento en que se le
 * avisa al dueño), el próximo intento espera esto en vez de un minuto.
 */
export const ESPERA_SI_LA_CAIDA_SE_ALARGA_MIN = 5;

/**
 * UNA "CAÍDA" DE 2 HORAS YA NO SE CALLA (R2.3 del repaso fiscal). Mientras el
 * SII no contesta, el aviso de las boletas atrasadas se calla porque ya avisa
 * la caída. Pero si la "caída" dura esto, medido como el atraso del documento
 * más viejo (su timbre más la ventana del sobre), puede ser algo que no se
 * arregla solo: el aviso de las boletas atrasadas vuelve a salir, con el
 * detalle del error.
 */
export const MINUTOS_DE_CAIDA_PARA_VOLVER_A_AVISAR = 120;

export function esperaTrasRechazoMin(intentos: number): number {
  const posicion = Math.min(Math.max(intentos, 1), ESPERAS_TRAS_UN_RECHAZO_MIN.length) - 1;
  return ESPERAS_TRAS_UN_RECHAZO_MIN[posicion];
}

export interface EnviarSobresPendientesOutput {
  /** DTEs considerados en esta corrida (los que esperan acumulando ventana NO cuentan como fallidos). */
  procesados: number;
  enviados: number;
  fallidos: number;
  sobres: number;
  /**
   * DTEs RETENIDOS: reservados en un sobre 'enviando' que quedó en duda. No
   * viajan hasta que un humano diga si ese sobre llegó al SII o no.
   */
  retenidos: number;
  /** Solo por dentro de la corrida: algún sobre encontró al SII caído (R1.1). */
  siiNoDisponible?: true;
  /** Solo por dentro de la corrida: qué dijo el error de la caída (R2.3). */
  detalleDeLaCaida?: string;
}

/**
 * Lo que una corrida tiene que avisar, juntado para avisarlo UNA vez al final
 * (F5.11 del ciclo fiscal): un lote partido que falla en sus dos mitades es un
 * solo problema, no dos avisos en la campana.
 */
interface AvisosDeLaCorrida {
  /** Sobres que el SII rechazó y cuyos documentos llegaron al tope de intentos. */
  rechazados: { sobre: SobreEnvio; cantidad: number; glosa: string } | null;
  /** Documentos que no se pudieron firmar y llegaron al tope de intentos (F5.4). */
  sinFirmar: { dte: DocumentoTributario; tipoSobre: TipoSobre; cantidad: number; motivo: MotivoDeNoFirmar } | null;
}

/**
 * Por qué no se pudo firmar: la `causa` es la clave del aviso (R1.2 del
 * repaso fiscal, uno por día y por causa) y el `texto`, qué hacer.
 */
interface MotivoDeNoFirmar {
  causa: 'folios-de-otro-rut' | 'certificado-o-folios';
  texto: string;
}

/** El texto del aviso cuando un documento no se puede firmar: qué hacer. */
function motivoDeNoFirmar(error: unknown): MotivoDeNoFirmar {
  if (error instanceof CafDeOtroRutAlTimbrarException) {
    return {
      causa: 'folios-de-otro-rut',
      texto: 'Los folios con que se iba a timbrar son de otro RUT. Carga los folios de tu propio RUT y vuelve a emitir el documento.',
    };
  }
  return { causa: 'certificado-o-folios', texto: 'Revisa el certificado digital y los folios cargados.' };
}

const SIN_TRABAJO: EnviarSobresPendientesOutput = {
  procesados: 0,
  enviados: 0,
  fallidos: 0,
  sobres: 0,
  retenidos: 0,
};

/**
 * Track G2 (cron 1/2): arma SOBRES reales. Toma los DTE "timbrado, no
 * enviado" (más viejos primero), los separa por envelope del SII (boletas vs
 * resto — no se mezclan) y decide el flush por política: sobre lleno O
 * ventana de acumulación vencida, lo que pase primero. Una corrida sin flush
 * no le pega al proveedor NI una vez.
 *
 * EL LOTE SE RECLAMA, NO SE LEE (P6): `reclamarPendientesDeEnvio` marca los
 * DTE como tomados con un UPDATE atómico, así que el botón de administración
 * y el cron disparados a la vez producen UN sobre — el segundo ve la cola
 * vacía. Antes los dos leían el mismo lote y los mismos folios viajaban al
 * SII en dos sobres con dos números de seguimiento, con el sobre perdedor
 * huérfano para siempre. Todo camino que NO termina en 'enviado' devuelve sus
 * documentos con `liberarReclamo`; si el proceso muere, el TTL del reclamo
 * los devuelve solo.
 *
 * Y SE RECLAMA POR LOTE, UN SOBRE POR ENVELOPE Y POR CORRIDA. El reclamo
 * marcaba TODO el backlog de una vez, con el TTL estampado al inicio: tras una
 * caída del proveedor —cientos de boletas acumuladas— la corrida tardaba más
 * que el TTL y los DTE que todavía esperaban su turno vencían su reclamo a
 * MITAD de la corrida; el cron de cada minuto los tomaba de nuevo y los mismos
 * folios viajaban en dos sobres. Ahora cada corrida reclama a lo sumo lo que
 * entra en un sobre, y RENUEVA la marca justo antes de la llamada de red: lo
 * que no conserve su reclamo se queda fuera del sobre en vez de viajar dos
 * veces.
 *
 * El envío tiene dos fases con persistencia entre medio:
 * 1. GENERACIÓN (por DTE): `generarDte` firma el documento y el XML queda
 *    registrado en el DTE. Si el sobre después falla, el reintento NO vuelve
 *    a generar (ahorro de llamadas y un solo timbre por folio).
 * 2. ENVÍO (por sobre): el sobre se persiste PRIMERO, en 'enviando', sin track
 *    y CON SUS DOCUMENTOS RESERVADOS (P4: el envío se anota antes de viajar),
 *    recién ahí `enviarSobre` con todos los XML → un TrackId, y el éxito
 *    guarda sobre + DTEs juntos (transacción del repo).
 *
 * ANTE LA DUDA, NO SE REENVÍA SOLO. Un crash entre la subida y el commit deja
 * el sobre 'enviando' con sus documentos anotados adentro. Esa constancia no
 * la leía nadie: los DTEs volvían solos al vencer el TTL y la corrida
 * siguiente los mandaba de nuevo, los mismos folios, a los cinco minutos y en
 * silencio. Ahora esos documentos quedan RETENIDOS (el reclamo no toca lo que
 * tiene sobre) y la corrida alerta hasta que un humano diga qué pasó con ese
 * sobre — la acción admin `resolver-envio`.
 *
 * Un DTE cuyo envío falla CON respuesta queda "timbrado" y sin sobre — ni se
 * pierde ni queda a medio camino — y se reintenta con espera creciente (F4.5):
 * el reclamo YA es la cola de reintento, y la espera es la misma marca del
 * reclamo puesta en el futuro. El sobre de ese intento queda 'fallido', como
 * rastro.
 */
export class EnviarSobresPendientesUseCase {
  private readonly logger = new Logger(EnviarSobresPendientesUseCase.name);

  constructor(
    private readonly documentos: DocumentoTributarioRepository,
    private readonly sobres: SobreEnvioRepository,
    private readonly cafs: CafRepository,
    private readonly certificados: CertificadoRepository,
    private readonly almacenFirma: AlmacenFirmaPort,
    private readonly emisorDte: EmisorDtePort,
    private readonly publisher: EventPublisher,
    private readonly politica: PoliticaSobres = POLITICA_SOBRES_POR_DEFECTO,
    private readonly hoy: () => Date = () => new Date(),
  ) {}

  async execute(): Promise<EnviarSobresPendientesOutput> {
    const ahora = this.hoy();
    const retenidos = await this.alertarSobresEnDuda(ahora);

    // P6: reclamados, no leídos — el cron y el botón a la vez arman UN sobre.
    // Un reclamo por envelope, acotado a lo que entra en un sobre: así la
    // corrida dura lo que dura UN sobre y el TTL del reclamo —dimensionado
    // para eso— vuelve a ser verdad.
    const boletas = await this.documentos.reclamarPendientesDeEnvio(ahora, {
      soloBoletas: true,
      limite: this.politica.maxBoletasPorSobre,
    });
    const otros = await this.documentos.reclamarPendientesDeEnvio(ahora, {
      soloBoletas: false,
      limite: this.politica.maxOtrosPorSobre,
    });
    const pendientes = [...boletas, ...otros];
    if (pendientes.length === 0) {
      return { ...SIN_TRABAJO, retenidos };
    }

    const certificado = await this.certificados.vigente(ahora);
    if (!certificado) {
      // Sin certificado vigente no se firma nada (RN-12 de fiscal) — no tiene
      // sentido intentar ninguno de los pendientes esta corrida. Se devuelven
      // al instante: que esperen el certificado, no el TTL del reclamo.
      return this.noSePuedeFirmar(pendientes, ahora, retenidos, 'No hay un certificado digital vigente.');
    }
    let credenciales: CredencialesFirma;
    try {
      credenciales = await this.almacenFirma.obtenerCredenciales(certificado);
    } catch (error) {
      // EL CERTIFICADO NO ABRE (R1.7 del repaso fiscal): antes la corrida se
      // caía acá, los documentos esperaban el TTL del reclamo y nadie se
      // enteraba. Ahora vuelven a la cola y, si hay boletas atrasadas, se avisa.
      this.logger.error(
        'No se pudieron abrir las credenciales del certificado: no sale nada al SII en esta corrida.',
        error instanceof Error ? error.stack : error,
      );
      return this.noSePuedeFirmar(pendientes, ahora, retenidos, 'No pudimos abrir el certificado digital.');
    }
    // Un juego de avisos por tipo de sobre (R2.5 del repaso fiscal): uno solo
    // sumaba boletas y facturas con la clave de las boletas, y el aviso de las
    // facturas no volvía nunca.
    const avisosBoletas: AvisosDeLaCorrida = { rechazados: null, sinFirmar: null };
    const avisosOtros: AvisosDeLaCorrida = { rechazados: null, sinFirmar: null };

    const resultadoBoletas = await this.procesarGrupo(
      boletas,
      'boleta',
      this.politica.maxBoletasPorSobre,
      this.politica.ventanaBoletasMin,
      ahora,
      credenciales,
      avisosBoletas,
    );
    const resultadoOtros = await this.procesarGrupo(
      otros,
      'dte',
      this.politica.maxOtrosPorSobre,
      this.politica.ventanaOtrosMin,
      ahora,
      credenciales,
      avisosOtros,
    );

    // Con el SII caído, el aviso de la caída ya dice qué pasa: el de las
    // boletas atrasadas mandaría a revisar el certificado sin motivo. Salvo
    // que la "caída" ya lleve 2 horas (R2.3): entonces vuelve, con el detalle.
    const siiCaido = resultadoBoletas.siiNoDisponible === true || resultadoOtros.siiNoDisponible === true;
    const detalle = resultadoBoletas.detalleDeLaCaida ?? resultadoOtros.detalleDeLaCaida ?? null;
    const caidaDeHoras = siiCaido && this.caidaLlevaHoras(pendientes, ahora);
    const motivo = caidaDeHoras
      ? `El SII lleva más de ${MINUTOS_DE_CAIDA_PARA_VOLVER_A_AVISAR / 60} horas sin recibirlas` +
        (detalle ? ` (${detalle})` : '') +
        '. Si el SII funciona para otros, puede ser la conexión o la configuración'
      : null;
    await this.alertarVencidosDePlazo(pendientes, ahora, motivo, !siiCaido || caidaDeHoras);
    await this.alertarOtrosAtrasados(pendientes, ahora, motivo, !siiCaido || caidaDeHoras);
    await this.avisar(avisosBoletas);
    await this.avisar(avisosOtros);

    return {
      procesados: resultadoBoletas.procesados + resultadoOtros.procesados,
      enviados: resultadoBoletas.enviados + resultadoOtros.enviados,
      fallidos: resultadoBoletas.fallidos + resultadoOtros.fallidos,
      sobres: resultadoBoletas.sobres + resultadoOtros.sobres,
      retenidos,
    };
  }

  /**
   * LOS SOBRES QUE QUEDARON EN DUDA, Y LOS FOLIOS QUE SE QUEDAN QUIETOS.
   *
   * Un sobre 'enviando' pasada la gracia es un proceso que murió entre subir
   * el archivo y anotar la respuesta: puede que el SII lo tenga y puede que
   * no. Sus documentos están reservados adentro y el reclamo no los toca, así
   * que NO se reenvían solos — ante la duda, un folio no vuelve a viajar. Lo
   * que sí pasa es que se avisa, fuerte y en cada corrida, hasta que alguien
   * consulte al SII y resuelva el sobre con la acción admin.
   *
   * Devuelve cuántos documentos quedan retenidos por esos sobres.
   */
  /** Sin con qué firmar: todo vuelve a la cola al instante y, si hay boletas atrasadas, se avisa. */
  private async noSePuedeFirmar(
    pendientes: DocumentoTributario[],
    ahora: Date,
    retenidos: number,
    motivo: string,
  ): Promise<EnviarSobresPendientesOutput> {
    await this.alertarVencidosDePlazo(pendientes, ahora, motivo, true);
    await this.alertarOtrosAtrasados(pendientes, ahora, motivo, true);
    await this.documentos.liberarReclamo(pendientes);
    return {
      procesados: pendientes.length,
      enviados: 0,
      fallidos: pendientes.length,
      sobres: 0,
      retenidos,
    };
  }

  private async alertarSobresEnDuda(ahora: Date): Promise<number> {
    const gracia = Number(process.env.FISCAL_SOBRE_GRACIA_MIN ?? GRACIA_SOBRE_ENVIANDO_MIN_POR_DEFECTO);
    const enDuda = await this.sobres.atascadosEnEnvio(new Date(ahora.getTime() - gracia * 60_000));
    if (enDuda.length === 0) {
      return 0;
    }
    const retenidos = enDuda.reduce((total, sobre) => total + sobre.cantidadDocumentos, 0);
    // El log lo lee un programador; el aviso de la campana, el administrador
    // que puede revisarlo con el SII. Sin esto, los folios quedaban retenidos
    // sin que nadie del negocio se enterara.
    await this.publisher.publish(
      enDuda.map((s) => new EnvioEnDuda(s.id.toString(), s.cantidadDocumentos, s.tipoSobre, s.enviadoEn.toISOString())),
    );
    this.logger.error(
      `${enDuda.length} sobre(s) quedaron en 'enviando' hace más de ${gracia} min (ids: ` +
        `${enDuda.map((s) => s.id.toString()).join(', ')}): pudieron haber llegado al SII. ` +
        `${retenidos} documento(s) quedan RETENIDOS y no se reenvían solos — hay que consultar al SII ` +
        `y resolver cada sobre (POST /fiscal/procesos/sobres/:id/resolver-envio).`,
    );
    return retenidos;
  }

  private async procesarGrupo(
    grupo: DocumentoTributario[],
    tipoSobre: TipoSobre,
    maxPorSobre: number,
    ventanaMin: number,
    ahora: Date,
    credenciales: CredencialesFirma,
    avisos: AvisosDeLaCorrida,
  ): Promise<EnviarSobresPendientesOutput> {
    const resultado: EnviarSobresPendientesOutput = { ...SIN_TRABAJO };
    // Desde cuándo vale la marca del reclamo de este grupo. Cada renovación la
    // adelanta: es el token del compare-and-swap del repositorio.
    const reclamo = { desde: ahora };

    // El grupo viene más viejos primero (contrato del reclamo). Se flushea
    // mientras haya sobre lleno o el más viejo del remanente tenga la ventana
    // vencida; el resto sigue acumulando para la próxima corrida.
    let restantes = grupo;
    let primerLote = true;
    while (restantes.length > 0 && this.tocaFlush(restantes, maxPorSobre, ventanaMin, ahora)) {
      // EL SOBRE QUE EL SII RECHAZÓ SE PARTE EN DOS (F4.5): uno malo trababa a
      // todos. Solo el primer lote de la corrida se parte; el resto viaja junto,
      // salvo lo que el SII ya rechazó entero, que nunca viaja en un sobre más
      // grande que el que le toca por sus rechazos (R2.2).
      const tamano = Math.min(
        primerLote ? tamanoDelLote(restantes, maxPorSobre) : maxPorSobre,
        topePorRechazosDelSobreEntero(restantes, maxPorSobre),
      );
      primerLote = false;
      const lote = restantes.slice(0, tamano);
      restantes = restantes.slice(tamano);
      resultado.procesados += lote.length;

      const sinFirmar: Array<{ dte: DocumentoTributario; error: unknown }> = [];
      const listos = await this.generarLote(lote, credenciales, resultado, sinFirmar);
      // LOS QUE NO SE PUDIERON FIRMAR ESPERAN (F5.4 del ciclo fiscal): antes
      // volvían a la cola al instante y sin sumar intento. Son los más viejos,
      // así que la corrida siguiente los volvía a tomar primero, y si llenaban
      // el lote las boletas buenas no salían nunca. Ahora suman un intento y
      // esperan como una subida rechazada (F4.5), y al tope se avisa.
      await this.postergarSinFirmar(sinFirmar, tipoSobre, ahora, avisos);
      if (listos.length === 0) {
        continue;
      }

      // EL RECLAMO SE RENUEVA JUSTO ANTES DE LA LLAMADA DE RED. Firmar el lote
      // pudo haber tardado más que el TTL; si en el medio otra corrida se
      // llevó alguno de estos DTE, el compare-and-swap no lo devuelve y ese
      // documento NO entra al sobre — mandarlo igual sería el mismo folio en
      // dos envíos al SII.
      // Y SE RENUEVA JUNTO CON LO QUE SIGUE ESPERANDO TURNO (R2.1 del repaso
      // fiscal): la renovación mueve la hora de referencia del grupo, y lo que
      // quedaba con la marca vieja ya no salía en esta corrida y quedaba
      // tomado hasta que venciera el reclamo.
      const { vigentes, siguenReclamados } = await this.soloLosQueSiguenReclamados(listos, restantes, reclamo);
      restantes = siguenReclamados;
      resultado.fallidos += listos.length - vigentes.length;
      if (vigentes.length === 0) {
        continue;
      }

      // EL ENVÍO SE ANOTA ANTES DE VIAJAR (P4): el sobre nace 'enviando', CON
      // SUS DOCUMENTOS RESERVADOS ADENTRO, y se persiste ANTES de la llamada
      // al proveedor. Si el proceso muere justo después de subir, queda esta
      // constancia —un sobre 'enviando' sin track, que dice QUÉ folios
      // pudieron haber llegado— y esos documentos quedan retenidos hasta que
      // un humano resuelva el sobre. Antes la constancia era un sobre huérfano
      // que nadie leía y los folios se reenviaban solos a los cinco minutos.
      const sobre = SobreEnvio.crear({
        tipoSobre,
        rutEmisor: vigentes[0].dte.datosOrigen.emisor.rut,
        cantidadDocumentos: vigentes.length,
        enviadoEn: ahora,
        primeraConsultaEn: sumarMinutos(ahora, this.politica.primeraConsultaMin),
      });
      for (const { dte } of vigentes) {
        dte.reservarEnSobre(sobre.id);
      }
      await this.sobres.guardarConDocumentos(sobre, vigentes.map((l) => l.dte));

      let trackId: TrackId;
      try {
        ({ trackId } = await this.emisorDte.enviarSobre(vigentes, tipoSobre === 'boleta', credenciales));
      } catch (error) {
        if (error instanceof EnvioSinRespuestaDelSiiException) {
          // EL SOBRE SALIÓ Y NO HUBO RESPUESTA (corte por tiempo, conexión
          // caída a mitad): el SII puede tenerlo. Se queda igual que si el
          // proceso hubiera muerto ahí, 'enviando' y con sus documentos
          // reservados adentro, para que el reclamo no los vuelva a tomar y no
          // viajen otra vez con los mismos folios. Pasada la gracia lo avisa
          // `alertarSobresEnDuda`, y se resuelve consultando al SII
          // (`resolver-envio`) antes de que nada se reenvíe.
          this.logger.error(
            `El sobre ${sobre.id.toString()} (${tipoSobre}, ${vigentes.length} DTEs) salió y el SII no contestó: ` +
              `queda EN DUDA y sus documentos retenidos, sin reenviarse. ${error.message}`,
          );
          resultado.fallidos += vigentes.length;
          continue;
        }
        resultado.fallidos += vigentes.length;
        if (error instanceof SiiNoDisponibleException) {
          resultado.siiNoDisponible = true;
          resultado.detalleDeLaCaida ??= error.message;
          await this.postergarPorCaida(sobre, vigentes.map((l) => l.dte), error, ahora, ventanaMin);
          continue;
        }
        await this.postergarTrasRechazo(sobre, vigentes.map((l) => l.dte), error, ahora, avisos);
        continue;
      }

      // EL SII YA LO TIENE. Si anotarlo falla de acá en adelante, el sobre se
      // queda 'enviando' con sus documentos reservados: en duda, que es la
      // verdad. Antes este error caía en el mismo catch que el rechazo, los
      // documentos se soltaban y viajaban otra vez con los mismos folios.
      try {
        sobre.registrarEnvio(trackId);
        for (const { dte } of vigentes) {
          dte.marcarEnviado(trackId, sobre.id);
        }
        await this.sobres.guardarConDocumentos(sobre, vigentes.map((l) => l.dte));
        await this.publisher.publish(vigentes.flatMap((l) => l.dte.pullDomainEvents()));
        resultado.enviados += vigentes.length;
        resultado.sobres += 1;
      } catch (error) {
        this.logger.error(
          `El SII recibió el sobre ${sobre.id.toString()} (track ${trackId.valor}) y no se pudo anotar: ` +
            `queda EN DUDA, con sus documentos retenidos.`,
          error instanceof Error ? error.stack : error,
        );
        resultado.fallidos += vigentes.length;
      }
    }

    // Lo que sigue acumulando ventana no viaja en esta corrida: se devuelve a
    // la cola para que la corrida que sí flushee lo pueda reclamar.
    await this.documentos.liberarReclamo(restantes);

    return resultado;
  }

  /**
   * EL SII NO RECIBIÓ EL SOBRE (contestó que no). El sobre queda 'fallido'
   * como rastro y sus documentos vuelven a la cola con su XML ya generado,
   * pero no al minuto siguiente: cada uno suma un intento y espera según los
   * que lleva (F4.5). Con el 405 se espera más y no se cuenta. Al llegar a
   * `INTENTOS_PARA_AVISAR` se le avisa al administrador, una vez, con el aviso
   * de los envíos que necesitan que alguien los mire. El aviso sale al final de
   * la corrida, uno solo aunque fallen varios sobres (F5.11).
   */
  private async postergarTrasRechazo(
    sobre: SobreEnvio,
    dtes: DocumentoTributario[],
    error: unknown,
    ahora: Date,
    avisos: AvisosDeLaCorrida,
  ): Promise<void> {
    const glosa = error instanceof Error ? error.message : String(error);
    this.logger.error(
      `Falló el envío del sobre (${sobre.tipoSobre}, ${dtes.length} DTEs) al proveedor`,
      error instanceof Error ? error.stack : error,
    );
    const limitado = error instanceof EnvioLimitadoPorElSiiException;
    sobre.marcarFallido(glosa);
    let alTope = 0;
    for (const dte of dtes) {
      dte.soltarDelSobre();
      if (!limitado && dte.registrarIntentoFallido() === INTENTOS_PARA_AVISAR) {
        alTope++;
      }
    }
    await this.sobres.guardarConDocumentos(sobre, dtes);

    const porEspera = new Map<number, DocumentoTributario[]>();
    for (const dte of dtes) {
      const minutos = limitado ? ESPERA_SI_EL_SII_PIDE_CALMA_MIN : esperaTrasRechazoMin(dte.intentosDeSubida);
      porEspera.set(minutos, [...(porEspera.get(minutos) ?? []), dte]);
    }
    for (const [minutos, grupo] of porEspera) {
      await this.documentos.postergarEnvio(grupo, sumarMinutos(ahora, minutos));
    }

    if (alTope > 0) {
      avisos.rechazados = avisos.rechazados
        ? { ...avisos.rechazados, cantidad: avisos.rechazados.cantidad + dtes.length }
        : { sobre, cantidad: dtes.length, glosa };
    }
  }

  /**
   * NO SE PUDO FIRMAR (F5.4): sin CAF para su folio, o la firma falló (por
   * ejemplo, folios de otro RUT, F2.5). Cada uno suma un intento y espera lo
   * mismo que una subida rechazada; mientras espera, el reclamo no lo toma y
   * las boletas que vienen detrás salen. Al llegar a `INTENTOS_PARA_AVISAR` se
   * le avisa al dueño qué hacer.
   */
  private async postergarSinFirmar(
    sinFirmar: Array<{ dte: DocumentoTributario; error: unknown }>,
    tipoSobre: TipoSobre,
    ahora: Date,
    avisos: AvisosDeLaCorrida,
  ): Promise<void> {
    for (const { dte, error } of sinFirmar) {
      const intentos = dte.registrarIntentoFallido();
      await this.documentos.guardar(dte);
      await this.documentos.postergarEnvio([dte], sumarMinutos(ahora, esperaTrasRechazoMin(intentos)));
      if (intentos !== INTENTOS_PARA_AVISAR) {
        continue;
      }
      avisos.sinFirmar = avisos.sinFirmar
        ? { ...avisos.sinFirmar, cantidad: avisos.sinFirmar.cantidad + 1 }
        : { dte, tipoSobre, cantidad: 1, motivo: motivoDeNoFirmar(error) };
    }
  }

  /** Un aviso por problema, por tipo de sobre y por corrida (F5.11 y R2.5). La corrida es de un solo negocio. */
  private async avisar(avisos: AvisosDeLaCorrida): Promise<void> {
    const eventos: EnvioEnDuda[] = [];
    if (avisos.rechazados) {
      const { sobre, cantidad, glosa } = avisos.rechazados;
      eventos.push(
        new EnvioEnDuda(sobre.id.toString(), cantidad, sobre.tipoSobre, sobre.enviadoEn.toISOString(), INTENTOS_PARA_AVISAR, glosa),
      );
    }
    if (avisos.sinFirmar) {
      const { dte, tipoSobre, cantidad, motivo } = avisos.sinFirmar;
      eventos.push(
        new EnvioEnDuda(
          dte.id.toString(),
          cantidad,
          tipoSobre,
          (dte.timbradoEn ?? this.hoy()).toISOString(),
          INTENTOS_PARA_AVISAR,
          motivo.texto,
          true,
          motivo.causa,
        ),
      );
    }
    if (eventos.length > 0) {
      await this.publisher.publish(eventos);
    }
  }

  /**
   * EL SII NO ESTÁ DISPONIBLE (R1.1 del repaso fiscal): no se consiguió el
   * token o la red se cayó antes de subir. No salió nada, así que no es culpa
   * de los documentos: vuelven a la cola SIN sumar intento y se prueba de
   * nuevo al minuto, o a los 5 si la caída se alarga (R2.8). Si la caída ya atrasa al más viejo más de
   * `MINUTOS_DE_CAIDA_PARA_AVISAR`, se le avisa al dueño que saldrán solos;
   * el aviso es uno por día (la clave es el problema, no el sobre).
   */
  private async postergarPorCaida(
    sobre: SobreEnvio,
    dtes: DocumentoTributario[],
    error: SiiNoDisponibleException,
    ahora: Date,
    ventanaMin: number,
  ): Promise<void> {
    // Cuánto lleva atrasado el más viejo: con eso se mide cuánto dura la caída.
    const atraso = Math.max(...dtes.map((d) => edadEnMinutos(d, ahora))) - ventanaMin;
    const caidaLarga = atraso >= MINUTOS_DE_CAIDA_PARA_AVISAR;
    const espera = caidaLarga ? ESPERA_SI_LA_CAIDA_SE_ALARGA_MIN : ESPERA_SI_EL_SII_NO_ESTA_MIN;
    this.logger.warn(
      `El SII no está disponible (${sobre.tipoSobre}, ${dtes.length} DTEs): se reintenta en ` +
        `${espera} min sin contar el intento. ${error.message}`,
    );
    sobre.marcarFallido(error.message);
    for (const dte of dtes) {
      dte.soltarDelSobre();
    }
    await this.sobres.guardarConDocumentos(sobre, dtes);
    await this.documentos.postergarEnvio(dtes, sumarMinutos(ahora, espera));

    if (caidaLarga) {
      await this.publisher.publish([new EnvioAlSiiDetenido('sii-no-disponible', dtes.length, sobre.tipoSobre)]);
    }
  }

  /**
   * Renueva el reclamo del lote Y DEL RESTO DEL GRUPO, y devuelve SOLO los
   * que lo conservaron.
   *
   * El que no vuelve es un documento cuyo reclamo venció mientras esta corrida
   * lo trabajaba y que ya está en manos de otra: se lo deja ir en silencio
   * (la otra corrida lo va a enviar) en vez de meterlo igual en este sobre,
   * que es como el mismo folio terminaba viajando dos veces.
   *
   * El resto se renueva en la misma pasada (R2.1 del repaso fiscal): todo el
   * grupo comparte la hora de referencia, y si solo se renovaba el lote, el
   * siguiente lote del grupo ya no coincidía con su marca y no salía.
   */
  private async soloLosQueSiguenReclamados(
    lote: DocumentoParaSobre[],
    resto: DocumentoTributario[],
    reclamo: { desde: Date },
  ): Promise<{ vigentes: DocumentoParaSobre[]; siguenReclamados: DocumentoTributario[] }> {
    const ahora = this.hoy();
    const conservados = new Set(
      await this.documentos.renovarReclamo([...lote.map((l) => l.dte), ...resto], reclamo.desde, ahora),
    );
    reclamo.desde = ahora;
    const vigentes = lote.filter((l) => conservados.has(l.dte.id.toString()));
    // Lo que perdió su reclamo es de otra corrida: ni se manda ni se suelta.
    const siguenReclamados = resto.filter((d) => conservados.has(d.id.toString()));
    const perdidos = lote.length - vigentes.length + resto.length - siguenReclamados.length;
    if (perdidos > 0) {
      this.logger.error(
        `${perdidos} DTE(s) perdieron su reclamo mientras se armaba el sobre ` +
          `(la corrida tardó más que FISCAL_RECLAMO_SOBRE_TTL_SEG): quedan fuera de este sobre para ` +
          `no mandar el mismo folio dos veces.`,
      );
    }
    return { vigentes, siguenReclamados };
  }

  /** Fase de generación: firma los DTE del lote que aún no tienen XML. Los que no se firman van a `sinFirmar`. */
  private async generarLote(
    lote: DocumentoTributario[],
    credenciales: CredencialesFirma,
    resultado: EnviarSobresPendientesOutput,
    sinFirmar: Array<{ dte: DocumentoTributario; error: unknown }>,
  ): Promise<DocumentoParaSobre[]> {
    const listos: DocumentoParaSobre[] = [];
    for (const documento of lote) {
      if (documento.xmlFirmado !== null) {
        listos.push({ dte: documento, xmlFirmado: documento.xmlFirmado });
        continue;
      }
      const caf = await this.cafs.cafParaFolio(documento.tipoDte, documento.folio!);
      if (caf === null) {
        // No debería pasar (ya se timbró con un CAF vigente), pero si el único
        // CAF vigente se agotó/venció justo después, no hay con qué firmar —
        // se deja pendiente, no se pierde.
        resultado.fallidos++;
        sinFirmar.push({ dte: documento, error: null });
        continue;
      }
      try {
        const xmlFirmado = await this.emisorDte.generarDte(documento, caf, credenciales);
        documento.registrarXmlFirmado(xmlFirmado);
        await this.documentos.guardar(documento);
        listos.push({ dte: documento, xmlFirmado });
      } catch (error) {
        this.logger.error(
          `Falló la generación del DTE (Origen: ${documento.documentoOrigenId.toString()}, Tipo: ${documento.tipoDte.codigo})`,
          error instanceof Error ? error.stack : error,
        );
        resultado.fallidos++;
        sinFirmar.push({ dte: documento, error });
      }
    }
    return listos;
  }

  /** ¿El documento más viejo ya lleva `MINUTOS_DE_CAIDA_PARA_VOLVER_A_AVISAR` de atraso? (R2.3) */
  private caidaLlevaHoras(pendientes: DocumentoTributario[], ahora: Date): boolean {
    return pendientes.some((d) => {
      const ventana = d.tipoDte.esBoleta() ? this.politica.ventanaBoletasMin : this.politica.ventanaOtrosMin;
      return d.estado.esTimbrado() && edadEnMinutos(d, ahora) - ventana >= MINUTOS_DE_CAIDA_PARA_VOLVER_A_AVISAR;
    });
  }

  private tocaFlush(restantes: DocumentoTributario[], maxPorSobre: number, ventanaMin: number, ahora: Date): boolean {
    if (restantes.length >= maxPorSobre) {
      return true;
    }
    return edadEnMinutos(restantes[0], ahora) >= ventanaMin;
  }

  /**
   * Boletas que siguen sin enviarse pasado el plazo legal de 1 hora: rastro en
   * el log y, desde R1.7 del repaso fiscal, un aviso al dueño (uno por día) con
   * cuántas son y qué revisar. Antes quedaba solo en el log.
   *
   * Las facturas, notas y guías tienen su propio plazo y su propio aviso
   * (R2.6): antes solo contaban las boletas, y una factura trabada por el
   * certificado no avisaba nunca.
   */
  private async alertarVencidosDePlazo(
    pendientes: DocumentoTributario[],
    ahora: Date,
    motivo: string | null,
    avisar: boolean,
  ): Promise<void> {
    const vencidas = pendientes.filter(
      (d) => d.tipoDte.esBoleta() && d.estado.esTimbrado() && edadEnMinutos(d, ahora) >= PLAZO_LEGAL_BOLETA_MIN,
    );
    if (vencidas.length === 0) {
      return;
    }
    this.logger.error(
      `${vencidas.length} boleta(s) timbradas hace más de ${PLAZO_LEGAL_BOLETA_MIN} min siguen sin enviarse al SII ` +
        `(plazo legal Res. 74/2020 excedido — revisar proveedor/certificado; se seguirá reintentando).`,
    );
    if (avisar) {
      await this.publisher.publish([new EnvioAlSiiDetenido('boletas-atrasadas', vencidas.length, 'boleta', motivo)]);
    }
  }

  private async alertarOtrosAtrasados(
    pendientes: DocumentoTributario[],
    ahora: Date,
    motivo: string | null,
    avisar: boolean,
  ): Promise<void> {
    const atrasados = pendientes.filter(
      (d) => !d.tipoDte.esBoleta() && d.estado.esTimbrado() && edadEnMinutos(d, ahora) >= PLAZO_AVISO_OTROS_MIN,
    );
    if (atrasados.length === 0) {
      return;
    }
    this.logger.error(
      `${atrasados.length} factura(s), nota(s) o guía(s) timbradas hace más de ${PLAZO_AVISO_OTROS_MIN / 60} h ` +
        `siguen sin enviarse al SII (revisar proveedor/certificado; se seguirá reintentando).`,
    );
    if (avisar) {
      await this.publisher.publish([new EnvioAlSiiDetenido('documentos-atrasados', atrasados.length, 'dte', motivo)]);
    }
  }
}

function edadEnMinutos(documento: DocumentoTributario, ahora: Date): number {
  // Un DTE sin `timbradoEn` (filas previas a Track G2) se trata como
  // infinitamente viejo: se flushea de inmediato.
  if (documento.timbradoEn === null) {
    return Number.POSITIVE_INFINITY;
  }
  return (ahora.getTime() - documento.timbradoEn.getTime()) / 60_000;
}

/**
 * Cuántos documentos van en el primer sobre de la corrida. Si el más viejo ya
 * fue rechazado, viaja la mitad de los que fueron rechazados con él (los que
 * llevan sus mismos intentos): de mitad en mitad, el documento malo termina
 * solo y los demás pasan.
 */
function tamanoDelLote(restantes: DocumentoTributario[], maxPorSobre: number): number {
  const intentos = restantes[0].intentosDeSubida;
  if (intentos === 0) {
    return maxPorSobre;
  }
  let juntos = 0;
  while (juntos < restantes.length && restantes[juntos].intentosDeSubida === intentos) {
    juntos++;
  }
  return Math.min(maxPorSobre, Math.max(1, Math.ceil(juntos / 2)));
}

/**
 * CADA RECHAZO DEL SOBRE ENTERO PARTE EL SOBRE EN DOS (R2.2 del repaso fiscal).
 * Un documento que el SII rechazó entero `r` veces viaja en un sobre de a lo
 * sumo `maxPorSobre / 2^r`, contando el mayor `r` de los que van con él. Así el
 * malo termina solo después de unos pocos rechazos (7 con sobres de 100), y
 * solo entonces se rechaza. Sin esto, con dos malos, uno en cada mitad, las
 * dos mitades se rechazaban juntas, quedaban con los mismos intentos y se
 * volvían a partir igual, para siempre.
 */
function topePorRechazosDelSobreEntero(restantes: DocumentoTributario[], maxPorSobre: number): number {
  let mayor = 0;
  let caben = 0;
  while (caben < restantes.length) {
    const conEste = Math.max(mayor, restantes[caben].rechazosDelSobreEntero);
    if (caben + 1 > Math.max(1, Math.ceil(maxPorSobre / 2 ** conEste))) {
      break;
    }
    mayor = conEste;
    caben++;
  }
  return Math.max(1, caben);
}

function sumarMinutos(fecha: Date, minutos: number): Date {
  return new Date(fecha.getTime() + minutos * 60_000);
}
