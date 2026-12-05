import { DocumentoTributario } from '../entities/documento-tributario.entity';
import { Caf } from '../entities/caf.entity';
import { TrackId } from '../value-objects/track-id.vo';
import { CredencialesFirma } from './almacen-firma.port';

/** Veredicto puntual de UN documento (consulta de detalle, no de sobre). */
export interface EstadoConsulta {
  codigo: string;
  estado?: string;
  glosa: string;
}

/**
 * Veredicto de un SOBRE completo. Los contadores vienen del SII: si
 * `rechazados` o `reparos` conviven con `aceptados`, el resultado es mixto y
 * hay que bajar al detalle por documento (`veredictoDe`, o si el canal no lo
 * trae, `consultarEstadoDte`).
 *
 * `revisar` (F4.6 y F4.8 del 01-12): el SII ya contestó, pero lo que dijo no
 * deja decidir solo (un envío repetido, un rechazo que no dice de qué
 * documento, un estado que no conocemos). No se da nada por aceptado ni por
 * rechazado que no se sepa: el sobre va a revisión y se avisa.
 */
export interface EstadoConsultaSobre {
  codigo: 'en_proceso' | 'aceptado' | 'rechazado' | 'mixto' | 'revisar';
  aceptados: number;
  rechazados: number;
  reparos: number;
  estado?: string;
  glosa: string;
  /**
   * El veredicto de cada documento, sacado de la MISMA respuesta del sobre
   * (F4.10 del 01-12): con esto no se le vuelve a preguntar al SII documento
   * por documento. `null` si la respuesta no permite saberlo: ese documento
   * queda para revisión.
   */
  veredictoDe?: (tipoDte: number, folio: number) => EstadoConsulta | null;
}

/** Lo que se necesita del sobre para consultar su estado sin cargar los DTEs. */
export interface ReferenciaSobre {
  trackId: TrackId;
  esBoleta: boolean;
  rutEmisor: string;
}

/** Un DTE listo para viajar: la entidad + su XML ya firmado. */
export interface DocumentoParaSobre {
  dte: DocumentoTributario;
  xmlFirmado: string;
}

/**
 * Puerto de conexión con el proveedor externo que firma y envía los DTE al SII.
 * Representa al "Agente Emisor" (por ejemplo, SimpleAPI, LibreDTE).
 *
 * Track G2: el puerto opera a nivel SOBRE (la unidad real del SII), no de DTE
 * suelto. La generación/firma sí es por documento (así lo expone SimpleAPI),
 * y está separada del envío para que el use case pueda persistir el XML entre
 * ambas fases y no re-generar en un reintento.
 */
export abstract class EmisorDtePort {
  /**
   * Genera y firma UN DTE (timbre TED incluido). No lo envía al SII.
   * @returns el XML firmado, listo para entrar a un sobre.
   */
  abstract generarDte(dte: DocumentoTributario, caf: Caf, firma: CredencialesFirma): Promise<string>;

  /**
   * Arma el sobre (EnvioBOLETA o EnvioDTE según `esBoleta`) con TODOS los
   * documentos dados y lo envía al SII. Un solo RUT emisor y una sola firma
   * por sobre (exigencia del SII): los documentos deben ser del mismo tenant.
   * @returns TrackId único del sobre (compartido por todos sus DTEs).
   */
  abstract enviarSobre(
    documentos: DocumentoParaSobre[],
    esBoleta: boolean,
    firma: CredencialesFirma,
  ): Promise<{ trackId: TrackId }>;

  /** Consulta el estado de un sobre previamente enviado (1 llamada cubre todos sus DTEs). */
  abstract consultarEstadoSobre(sobre: ReferenciaSobre, firma: CredencialesFirma): Promise<EstadoConsultaSobre>;

  /**
   * Consulta el veredicto de UN documento puntual. Solo se usa para
   * desambiguar sobres con resultado mixto (caso raro) — no para polling
   * masivo, que va por sobre.
   */
  abstract consultarEstadoDte(dte: DocumentoTributario, firma: CredencialesFirma): Promise<EstadoConsulta>;

  /**
   * Recupera el PDF del documento desde el proveedor usando su XML firmado.
   */
  abstract obtenerPdf(dte: DocumentoTributario, firma: CredencialesFirma): Promise<Buffer>;
}
