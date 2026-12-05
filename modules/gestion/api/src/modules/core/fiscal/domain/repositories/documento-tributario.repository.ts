import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DocumentoTributario } from '../entities/documento-tributario.entity';
import { Caf } from '../entities/caf.entity';
import { TipoDte } from '../value-objects/tipo-dte.vo';
import { Folio } from '../value-objects/folio.vo';
import { EmisorFiscal, ReceptorDte } from '../datos-dte-origen';
import { FolioDeLaCajaDeUnaVenta } from './folios-de-la-caja.repository';

/**
 * Puerto de persistencia del DTE. `buscarPorOrigen` permite ir del documento
 * comercial (venta, NC, ND) a su DTE; `pendientesDeEnvio` alimenta el proceso
 * de armado de sobres.
 */
export abstract class DocumentoTributarioRepository {
  abstract guardar(documento: DocumentoTributario): Promise<void>;
  abstract buscarPorId(id: UniqueEntityId): Promise<DocumentoTributario | null>;
  /** DTE que declara al documento comercial dado (o null si aún no se emitió). */
  abstract buscarPorOrigen(documentoOrigenId: UniqueEntityId): Promise<DocumentoTributario | null>;
  /** Devuelve los DTEs que están en estado 'enviado' (tienen TrackId pero no tienen veredicto final). */
  abstract enviadosSinVeredicto(): Promise<DocumentoTributario[]>;
  /** DTE ya timbrados que todavía no se enviaron al SII, más viejos primero (los más urgidos por el plazo legal llenan el sobre antes). Vista de SOLO lectura: el armado de sobres usa `reclamarPendientesDeEnvio`. */
  abstract pendientesDeEnvio(): Promise<DocumentoTributario[]>;

  /**
   * RECLAMA los pendientes de envío para UN armador de sobres (P6): marca las
   * filas como tomadas (en el adapter real, un UPDATE atómico cuyo SELECT
   * interno usa FOR UPDATE SKIP LOCKED — mismo patrón que el reclamo del
   * outbox) y las devuelve más viejas primero. Un segundo lector simultáneo ve
   * la cola vacía.
   *
   * Existe porque `pendientesDeEnvio` era un SELECT pelado: el botón "enviar
   * sobres" de administración y el cron de cada minuto son dos caminos al
   * mismo trabajo DENTRO del mismo proceso (el guard del cron es un booleano
   * que solo lo protege de sí mismo), y los dos leían el mismo lote — los
   * mismos folios viajaban al SII en dos sobres con dos números de
   * seguimiento, y el sobre que perdía quedaba huérfano sin que nadie
   * consultara jamás su veredicto.
   *
   * El reclamo vence solo (TTL): si el proceso muere con el lote a medias, las
   * filas vuelven a ser reclamables sin limpieza manual. Los caminos de fallo
   * conocidos liberan explícitamente con `liberarReclamo` para no esperar el
   * TTL.
   *
   * SE RECLAMA POR LOTE, NO EL BACKLOG ENTERO. `limite` acota el reclamo a lo
   * que entra en UN sobre, y `soloBoletas` separa los dos envelopes. Antes se
   * marcaba TODO lo pendiente de una sola vez, con un TTL estampado al inicio
   * de la corrida: tras una caída del proveedor —cientos de boletas
   * acumuladas— la corrida tardaba más que el TTL y los documentos que
   * todavía esperaban su turno vencían su reclamo A MITAD de la corrida. El
   * cron de cada minuto los reclamaba de nuevo y los mismos folios viajaban al
   * SII en dos sobres con dos números de seguimiento: exactamente el defecto
   * que el reclamo vino a cerrar, reaparecido bajo la carga en que más
   * importa.
   *
   * Los documentos ya RESERVADOS en un sobre (`sobre_id` puesto) quedan fuera:
   * ese sobre pudo haber llegado al SII y sus folios no se vuelven a mandar
   * hasta que un humano diga qué pasó.
   */
  abstract reclamarPendientesDeEnvio(
    ahora: Date,
    opciones?: { soloBoletas?: boolean; limite?: number },
  ): Promise<DocumentoTributario[]>;

  /**
   * RENUEVA el reclamo de un lote que sigue en manos de esta corrida, y
   * devuelve los ids que efectivamente lo conservaron.
   *
   * Es un compare-and-swap sobre la marca: solo renueva las filas cuyo
   * `reclamado_hasta` sigue siendo EXACTAMENTE el que estampó este proceso
   * (`reclamadoEn` + TTL). Una fila que ya venció y fue reclamada por otra
   * corrida no vuelve, y el llamador la deja fuera del sobre — que es la única
   * forma honesta de no mandar dos veces el mismo folio cuando la generación
   * se estira más de lo previsto.
   */
  abstract renovarReclamo(
    documentos: DocumentoTributario[],
    reclamadoEn: Date,
    ahora: Date,
  ): Promise<string[]>;

  /** Devuelve documentos reclamados a la cola (el envío no ocurrió: sin certificado, ventana no vencida, sobre fallido). */
  abstract liberarReclamo(documentos: DocumentoTributario[]): Promise<void>;
  /**
   * Devuelve documentos a la cola, pero no antes de `hasta`: el SII no los
   * recibió y el próximo intento espera (F4.5). Usa la misma marca del reclamo,
   * que el armador de sobres ya respeta. Solo toca los que siguen 'timbrado'.
   */
  abstract postergarEnvio(documentos: DocumentoTributario[], hasta: Date): Promise<void>;
  /** Los DTEs que viajaron en el sobre dado (para aplicarles su veredicto). */
  abstract porSobre(sobreId: UniqueEntityId): Promise<DocumentoTributario[]>;

  /**
   * Los documentos que CONSUMIERON folio en un día calendario chileno
   * ('AAAA-MM-DD'), por su fecha de emisión. Es la materia prima del resumen
   * de ventas diarias: el reporte declara folios usados, y un folio se usó
   * aunque el SII después haya rechazado el documento.
   */
  abstract conFolioDelDiaChileno(dia: string): Promise<DocumentoTributario[]>;

  /**
   * El folio más bajo de ese tipo, entre `desde` y `hasta`, que ya lleva un
   * documento en el ambiente activo, o `null` si ninguno. Es lo que impide
   * cargar un archivo de folios cuyos números ya se usaron.
   */
  abstract primerFolioUsadoEntre(tipoDte: TipoDte, desde: number, hasta: number): Promise<number | null>;

  /**
   * Asigna el siguiente folio, timbra el documento con él y lo guarda, TODO EN
   * LA MISMA TRANSACCIÓN. Cierra la fuga que existía entre "asignar folio" y
   * "guardar documento" como dos operaciones sueltas: si el proceso moría en
   * el medio, el folio quedaba consumido sin documento, y el reintento
   * consumía otro. Un folio quemado no es un bug silencioso cualquiera: el
   * salto en la numeración después hay que explicárselo al SII.
   *
   * Devuelve `null` si no hay CAF vigente con folios (misma semántica que
   * `CafRepository.asignarFolioAtomico`); en ese caso no persiste nada.
   */
  abstract timbrarYGuardarAtomico(
    documento: DocumentoTributario,
    tipoDte: TipoDte,
    hoy: Date,
  ): Promise<{ caf: Caf; folio: Folio } | null>;

  /**
   * Timbra el documento con el folio que la CAJA INSTALADA ya imprimió en la
   * boleta (30-10-2026) y lo guarda, en una transacción. No toca el contador
   * del lote: ese folio se descontó cuando la caja lo apartó.
   *
   * Dentro de la transacción vuelve a leer, con candado, que el folio siga
   * anotado en esta venta, y el índice único de los documentos (un folio por
   * negocio, tipo y ambiente) impide que quede en dos. Si cualquiera de las
   * dos cosas falla lanza `FolioDeLaCajaNoValeException` y no guarda nada.
   */
  abstract timbrarConFolioDeLaCaja(
    documento: DocumentoTributario,
    folioDeLaCaja: FolioDeLaCajaDeUnaVenta,
    hoy: Date,
  ): Promise<{ caf: Caf; folio: Folio }>;

  /**
   * SALTAR FOLIO Y REEMITIR (6.3): folio nuevo para el documento, folio viejo
   * al registro de anulados, y el documento de vuelta en 'timbrado' — TODO en
   * la misma transacción, por la misma razón que `timbrarYGuardarAtomico`: un
   * crash a mitad de camino no puede dejar un folio consumido sin rastro ni un
   * anulado sin reemisión.
   *
   * `null` si no hay CAF vigente con folios: en ese caso NADA cambió y el
   * documento sigue con su veredicto original, reintentable cuando haya folios.
   *
   * Si otro reenvío del MISMO documento ganó la carrera (el doble toque), el
   * documento ya no está como se leyó: lanza la transición inválida sin tomar
   * folio. Dos reenvíos simultáneos no queman dos folios.
   */
  abstract reemitirConFolioNuevo(
    documento: DocumentoTributario,
    hoy: Date,
    /** Los datos del cliente corregidos, si se corrigieron (ver `volverATimbrar`). */
    receptor?: ReceptorDte | null,
    /** Los datos del negocio de hoy (ver `volverATimbrar`). */
    emisor?: EmisorFiscal | null,
  ): Promise<{ caf: Caf; folio: Folio; folioAnulado: number } | null>;
}

/** Token para el futuro DI de Nest. */

