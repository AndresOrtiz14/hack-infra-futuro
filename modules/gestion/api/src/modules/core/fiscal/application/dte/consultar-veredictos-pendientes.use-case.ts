import { Logger } from '@nestjs/common';
import { EventPublisher } from '@shared/application/event-publisher';
import { DocumentoTributarioRepository } from '../../domain/repositories/documento-tributario.repository';
import { SobreEnvioRepository } from '../../domain/repositories/sobre-envio.repository';
import { CertificadoRepository } from '../../domain/repositories/certificado.repository';
import { EmisorDtePort, EstadoConsultaSobre } from '../../domain/ports/emisor-dte.port';
import { AlmacenFirmaPort, CredencialesFirma } from '../../domain/ports/almacen-firma.port';
import { DocumentoTributario } from '../../domain/entities/documento-tributario.entity';
import { SobreEnvio } from '../../domain/entities/sobre-envio.entity';
import { EstadoDte } from '../../domain/value-objects/estado-dte.vo';
import { EnvioSinVeredicto } from '../../domain/events/envio-sin-veredicto.event';
import { esperaTrasRechazoMin, INTENTOS_PARA_AVISAR } from './enviar-sobres-pendientes.use-case';

/**
 * LOS RECHAZOS DEL SOBRE ENTERO (F4.7 del ciclo fiscal): el esquema, la
 * carátula o la firma del sobre. El SII corta antes de mirar los documentos
 * (SOK, CRT y FOK van antes que el proceso), así que no registra ninguno y
 * sus folios siguen libres.
 */
export const RECHAZOS_DEL_SOBRE_ENTERO = ['RSC', 'RCT', 'RFR'];

function esRechazoDelSobreEntero(veredicto: EstadoConsultaSobre): boolean {
  return (
    veredicto.codigo === 'rechazado' &&
    RECHAZOS_DEL_SOBRE_ENTERO.includes(veredicto.estado ?? '') &&
    veredicto.aceptados === 0 &&
    veredicto.reparos === 0
  );
}

/**
 * Ritmo y tope del polling de veredictos. El pacing vive en cada sobre
 * (`proximaConsultaEn`), NO en la frecuencia del cron: el cron puede correr
 * seguido, que una corrida sin sobres "vencidos" no llama al proveedor.
 */
export interface PoliticaConsulta {
  /** Minutos entre consultas de un mismo sobre mientras siga 'en proceso'. */
  intervaloConsultaMin: number;
  /** Cuántas consultas sin veredicto se toleran antes de marcar 'sin_respuesta' (≈ intervalo × tope de horas). */
  maxIntentos: number;
}

export const POLITICA_CONSULTA_POR_DEFECTO: PoliticaConsulta = {
  intervaloConsultaMin: 60,
  maxIntentos: 48,
};

/** Construye la política desde env (FISCAL_CONSULTA_INTERVALO_MIN, FISCAL_CONSULTA_MAX_INTENTOS). */
export function politicaConsultaDesdeEnv(env: NodeJS.ProcessEnv = process.env): PoliticaConsulta {
  const numero = (valor: string | undefined, porDefecto: number) => {
    const parseado = Number(valor);
    return Number.isFinite(parseado) && parseado > 0 ? parseado : porDefecto;
  };
  return {
    intervaloConsultaMin: numero(env.FISCAL_CONSULTA_INTERVALO_MIN, POLITICA_CONSULTA_POR_DEFECTO.intervaloConsultaMin),
    maxIntentos: numero(env.FISCAL_CONSULTA_MAX_INTENTOS, POLITICA_CONSULTA_POR_DEFECTO.maxIntentos),
  };
}

/**
 * Track G2 (cron 2/2): consulta veredictos POR SOBRE, no por DTE. Una llamada
 * al proveedor resuelve hasta 500 boletas / 2.000 documentos de una vez — el
 * grueso del ahorro de consultas junto al batching de envío.
 *
 * Por sobre vencido (`proximaConsultaEn <= ahora`):
 * - `en_proceso` → se reagenda (`intervaloConsultaMin`); al agotar
 *   `maxIntentos` pasa a 'sin_respuesta' (sus DTEs siguen 'enviado'; se
 *   reabre vía POST /fiscal/procesos/sobres/:id/reconsultar) y se publica
 *   `fiscal.envio-sin-veredicto` UNA vez, que le llega al dueño (F4.4).
 * - `aceptado` / `rechazado` (parejo) → se resuelven TODOS sus DTEs de una.
 * - `mixto` (raro; facturas) → puros reparos se resuelven en lote como
 *   aceptado_con_reparos; si hay mezcla real se baja al detalle documento por
 *   documento (`consultarEstadoDte`) SOLO para este sobre. Los que sigan en
 *   proceso quedan para la próxima corrida (el sobre no se cierra hasta que
 *   no quede ningún DTE 'enviado').
 *
 * Devuelve la cantidad de DTEs resueltos (los eventos `dte.aceptado` /
 * `dte.rechazado` salen igual que siempre: por DTE, vía guardar + outbox).
 */
export class ConsultarVeredictosPendientesUseCase {
  private readonly logger = new Logger(ConsultarVeredictosPendientesUseCase.name);

  constructor(
    private readonly sobres: SobreEnvioRepository,
    private readonly documentos: DocumentoTributarioRepository,
    private readonly emisor: EmisorDtePort,
    private readonly publisher: EventPublisher,
    private readonly certificados: CertificadoRepository,
    private readonly almacenFirma: AlmacenFirmaPort,
    private readonly politica: PoliticaConsulta = POLITICA_CONSULTA_POR_DEFECTO,
    private readonly hoy: () => Date = () => new Date(),
  ) {}

  async execute(): Promise<number> {
    const ahora = this.hoy();
    const pendientes = await this.sobres.pendientesDeConsulta(ahora);
    if (pendientes.length === 0) return 0;

    const certificado = await this.certificados.vigente(ahora);
    if (!certificado) {
      return 0; // Sin certificado vigente no podemos consultar
    }
    const firma = await this.almacenFirma.obtenerCredenciales(certificado);

    let resueltos = 0;
    for (const leido of pendientes) {
      // SE TOMA ANTES DE PREGUNTAR (F4.11 del 01-12): si otra corrida (el
      // cron y el botón, o dos servidores) ya lo tomó, se salta. El candado
      // dura un intervalo de consulta: si esta corrida muere a medio camino,
      // el sobre vuelve a consultarse a su ritmo de siempre.
      const sobre = await this.sobres.reclamarParaConsulta(
        leido.id,
        ahora,
        sumarMinutos(ahora, this.politica.intervaloConsultaMin),
      );
      if (sobre === null) {
        continue;
      }
      try {
        resueltos += await this.consultarSobre(sobre, firma, ahora);
      } catch (error) {
        this.logger.error(
          `Falló la consulta de veredicto del sobre ${sobre.id.toString()} (trackId ${sobre.trackId?.valor})`,
          error instanceof Error ? error.stack : error,
        );
      }
    }
    return resueltos;
  }

  private async consultarSobre(sobre: SobreEnvio, firma: CredencialesFirma, ahora: Date): Promise<number> {
    // `pendientesDeConsulta` solo trae sobres 'enviado', y un 'enviado'
    // siempre tiene track (lo escribió `registrarEnvio`).
    const veredicto = await this.emisor.consultarEstadoSobre(
      { trackId: sobre.trackId as NonNullable<typeof sobre.trackId>, esBoleta: sobre.esBoleta(), rutEmisor: sobre.rutEmisor },
      firma,
    );

    if (veredicto.codigo === 'en_proceso') {
      const agotado = this.reagendarOAgotar(sobre, ahora);
      await this.sobres.guardar(sobre);
      if (agotado) await this.avisarSinVeredicto(sobre);
      return 0;
    }

    const documentos = await this.documentos.porSobre(sobre.id);
    const sinResolver = documentos.filter((d) => d.estado.esEnviado());
    let resueltos = 0;

    if (veredicto.codigo === 'aceptado') {
      resueltos = await this.resolverTodos(sinResolver, EstadoDte.ACEPTADO, veredicto.glosa);
    } else if (esRechazoDelSobreEntero(veredicto)) {
      resueltos = await this.devolverALaCola(sinResolver, sobre.cantidadDocumentos, veredicto.glosa, ahora);
    } else if (veredicto.codigo === 'rechazado') {
      resueltos = await this.resolverTodos(sinResolver, EstadoDte.RECHAZADO, veredicto.glosa);
    } else if (veredicto.codigo === 'mixto' && veredicto.aceptados === 0 && veredicto.rechazados === 0) {
      // 'mixto' con puros reparos: todos aceptados con reparos, sin bajar al detalle.
      resueltos = await this.resolverTodos(sinResolver, EstadoDte.ACEPTADO_CON_REPAROS, veredicto.glosa);
    } else if (veredicto.veredictoDe) {
      // F4.10: la respuesta del sobre ya dice qué pasó con cada documento; no
      // se le vuelve a preguntar al SII uno por uno.
      resueltos = await this.resolverConLaRespuesta(sinResolver, veredicto.veredictoDe);
      if (!sobre.esBoleta()) {
        // F5.1: en facturas la respuesta del envío solo sabe por tipo. Lo que
        // no deja saber se le pregunta al SII documento por documento
        // (QueryEstDte, F4.3), en vez de mandar el sobre a revisión.
        const quedanSinSaber = sinResolver.filter((d) => d.estado.esEnviado());
        resueltos += await this.resolverPorDocumento(quedanSinSaber, firma);
      }
    } else if (veredicto.codigo === 'mixto') {
      resueltos = await this.resolverPorDocumento(sinResolver, firma);
    }

    const quedan = documentos.filter((d) => d.estado.esEnviado()).length;
    let agotado = false;
    let motivo: string | null = null;
    if (quedan === 0) {
      sobre.resolver(
        { aceptados: veredicto.aceptados, rechazados: veredicto.rechazados, reparos: veredicto.reparos },
        veredicto.glosa ?? null,
        ahora,
      );
    } else if (veredicto.codigo === 'revisar' || (veredicto.veredictoDe && sobre.esBoleta())) {
      // F4.6 y F4.8: el SII ya contestó y lo que dijo no deja decidir el resto.
      // Volver a preguntar trae la misma respuesta: a revisión ya, con aviso.
      // En facturas no: lo que QueryEstDte aún no sabe se vuelve a preguntar.
      this.mandarARevision(sobre, ahora, veredicto.glosa, quedan);
      motivo = veredicto.glosa;
      agotado = true;
    } else {
      // Quedaron DTEs sin veredicto individual: el sobre se vuelve a mirar.
      agotado = this.reagendarOAgotar(sobre, ahora);
    }
    await this.sobres.guardar(sobre);
    if (agotado) await this.avisarSinVeredicto(sobre, motivo);
    return resueltos;
  }

  private async resolverTodos(documentos: DocumentoTributario[], estado: EstadoDte, glosa: string | null | undefined): Promise<number> {
    for (const doc of documentos) {
      doc.resolver(estado, glosa ?? null);
      await this.documentos.guardar(doc);
      await this.publisher.publish(doc.pullDomainEvents());
    }
    return documentos.length;
  }

  /**
   * EL SII RECHAZÓ EL SOBRE ENTERO: sus documentos vuelven a la cola de envío
   * con su mismo folio y su XML firmado, y el próximo sobre los lleva, con la
   * misma espera que una subida rechazada (F4.5). Antes quedaban rechazados y
   * había que reemitirlos a mano, un folio nuevo por documento.
   *
   * Si el rechazo se repite (la firma o el esquema están mal y van a seguir
   * mal), al llegar a `INTENTOS_PARA_AVISAR` se rechazan como siempre, y ese
   * rechazo es el aviso al dueño. Devuelve cuántos quedaron rechazados.
   *
   * PERO SOLO SI VIAJABA SOLO (R2.2 del repaso fiscal). Con más de uno en el
   * sobre no se sabe cuál tiene la culpa: el lote de 100 se partía en 50, 25
   * y 13, y al cuarto rechazo caían las 13, aunque 12 eran buenas y el SII
   * nunca las registró. Ahora vuelven a la cola y el envío las sigue partiendo
   * (`tamanoDelLote`) hasta que el malo viaja solo; ese es el que se rechaza.
   */
  private async devolverALaCola(
    documentos: DocumentoTributario[],
    documentosDelSobre: number,
    glosa: string | null | undefined,
    ahora: Date,
  ): Promise<number> {
    // Cuentan solo los rechazos del sobre entero (R1.4 del repaso fiscal): los
    // fallos de antes de llegar al SII no lo acercan al tope.
    const viajabaSolo = documentosDelSobre <= 1 && documentos.length <= 1;
    const aRechazar = viajabaSolo
      ? documentos.filter((doc) => doc.rechazosDelSobreEntero + 1 >= INTENTOS_PARA_AVISAR)
      : [];
    const aLaCola = documentos.filter((doc) => !aRechazar.includes(doc));
    for (const doc of aLaCola) {
      doc.volverALaCola();
      // El intento de subida se sigue sumando: con él el envío parte el lote
      // para aislar al documento malo.
      doc.registrarIntentoFallido();
      await this.documentos.guardar(doc);
      await this.documentos.postergarEnvio([doc], sumarMinutos(ahora, esperaTrasRechazoMin(doc.rechazosDelSobreEntero)));
    }
    if (aLaCola.length > 0) {
      this.logger.warn(
        `El SII rechazó el sobre entero (${glosa ?? 'sin glosa'}): ${aLaCola.length} documento(s) vuelven a la ` +
          `cola con su mismo folio.`,
      );
    }
    return this.resolverTodos(aRechazar, EstadoDte.RECHAZADO, glosa);
  }

  /**
   * Cada documento con lo que dice de él la respuesta del sobre. El que la
   * respuesta no deja saber (`null`) queda 'enviado': en boletas el sobre va a
   * revisión; en facturas se pregunta por documento (QueryEstDte).
   */
  private async resolverConLaRespuesta(
    documentos: DocumentoTributario[],
    veredictoDe: NonNullable<EstadoConsultaSobre['veredictoDe']>,
  ): Promise<number> {
    let resueltos = 0;
    for (const doc of documentos) {
      const detalle = doc.folio === null ? null : veredictoDe(doc.tipoDte.codigo, doc.folio.valor);
      if (detalle === null || detalle.codigo === 'en_proceso') {
        continue;
      }
      doc.resolver(EstadoDte.desdeCodigo(detalle.codigo), detalle.glosa ?? null);
      await this.documentos.guardar(doc);
      await this.publisher.publish(doc.pullDomainEvents());
      resueltos++;
    }
    return resueltos;
  }

  /**
   * A REVISIÓN: el mismo 'sin_respuesta' del tope de consultas, con lo que dijo
   * el SII en la glosa del sobre. Deja de preguntarse solo, sus documentos sin
   * veredicto siguen 'enviado' y el dueño recibe el aviso de siempre.
   */
  private mandarARevision(sobre: SobreEnvio, ahora: Date, glosa: string, quedan: number): void {
    sobre.registrarConsultaEnProceso(ahora, sumarMinutos(ahora, this.politica.intervaloConsultaMin));
    sobre.agotarReintentos(glosa);
    this.logger.error(
      `Sobre ${sobre.id.toString()} (trackId ${sobre.trackId?.valor}): el SII contestó "${glosa}" y no deja saber ` +
        `qué pasó con ${quedan} documento(s). Queda 'sin_respuesta' para revisión. ` +
        `Reabrir con POST /fiscal/procesos/sobres/${sobre.id.toString()}/reconsultar.`,
    );
  }

  /** Veredicto mixto de verdad: una consulta de detalle POR DOCUMENTO, solo para este sobre (caso raro). */
  private async resolverPorDocumento(documentos: DocumentoTributario[], firma: CredencialesFirma): Promise<number> {
    let resueltos = 0;
    for (const doc of documentos) {
      const detalle = await this.emisor.consultarEstadoDte(doc, firma);
      if (detalle.codigo === 'en_proceso') {
        continue;
      }
      doc.resolver(EstadoDte.desdeCodigo(detalle.codigo), detalle.glosa ?? null);
      await this.documentos.guardar(doc);
      await this.publisher.publish(doc.pullDomainEvents());
      resueltos++;
    }
    return resueltos;
  }

  /** Reagenda la consulta; `true` si con esta se agotó el tope y el sobre pasó a 'sin_respuesta'. */
  private reagendarOAgotar(sobre: SobreEnvio, ahora: Date): boolean {
    sobre.registrarConsultaEnProceso(ahora, sumarMinutos(ahora, this.politica.intervaloConsultaMin));
    if (sobre.intentosConsulta < this.politica.maxIntentos) {
      return false;
    }
    sobre.agotarReintentos();
    this.logger.error(
      `Sobre ${sobre.id.toString()} (trackId ${sobre.trackId?.valor}, ${sobre.cantidadDocumentos} DTEs) ` +
        `agotó ${this.politica.maxIntentos} consultas sin veredicto del SII: queda 'sin_respuesta'. ` +
        `Reabrir con POST /fiscal/procesos/sobres/${sobre.id.toString()}/reconsultar.`,
    );
    return true;
  }

  /**
   * EL DUEÑO SE ENTERA (F4.4 del 01-12). Antes el sobre 'sin_respuesta' quedaba
   * solo en el log: sus documentos seguían "enviado" para siempre y nadie del
   * negocio sabía que había que volver a consultar. Sale una vez, después de
   * guardar el cambio de estado: el sobre ya no vuelve a pasar por acá hasta
   * que alguien lo reabra.
   */
  private async avisarSinVeredicto(sobre: SobreEnvio, motivo: string | null = null): Promise<void> {
    await this.publisher.publish([
      new EnvioSinVeredicto(
        sobre.id.toString(),
        sobre.cantidadDocumentos,
        sobre.tipoSobre,
        sobre.enviadoEn.toISOString(),
        sobre.trackId?.valor ?? null,
        motivo,
      ),
    ]);
  }
}

function sumarMinutos(fecha: Date, minutos: number): Date {
  return new Date(fecha.getTime() + minutos * 60_000);
}
