import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DteAceptado } from '../events/dte-aceptado.event';
import { DteRechazado } from '../events/dte-rechazado.event';
import { DteReemitido } from '../events/dte-reemitido.event';
import { DteAceptadoNoSeReemiteException } from '../../fiscal.exceptions';

import { EstadoDte } from '../value-objects/estado-dte.vo';
import { Folio } from '../value-objects/folio.vo';
import { TipoDte } from '../value-objects/tipo-dte.vo';
import { TrackId } from '../value-objects/track-id.vo';
import { DatosDteOrigen, EmisorFiscal, ReceptorDte } from '../datos-dte-origen';
import { TransicionDteInvalidaException } from '../../fiscal.exceptions';

export interface DocumentoTributarioProps {
  tipoDte: TipoDte;
  /**
   * Documento comercial que este DTE declara ante el SII (venta, NC, ND o
   * remito). Referencia CROSS-módulo SOLO por id: nunca la entidad de ventas.
   */
  documentoOrigenId: UniqueEntityId;
  estado: EstadoDte;
  /** Folio del CAF con que se timbró. Null hasta `timbrar` (RN-06). */
  folio: Folio | null;
  /**
   * Cuándo se timbró: desde acá corre el plazo legal de envío al SII (boletas:
   * máx. 1 hora, Res. Ex. 74/2020) y la ventana de acumulación del sobre.
   */
  timbradoEn: Date | null;
  /** TrackId que devuelve el SII al recibir el sobre. Null hasta `marcarEnviado` (RN-03). Compartido por todos los DTEs del mismo sobre. */
  trackId: TrackId | null;
  /** Sobre en que viajó al SII. Null hasta `marcarEnviado`. */
  sobreId: UniqueEntityId | null;
  /** XML firmado del DTE. Se registra al GENERARSE (antes del envío): si el envío del sobre falla, el reintento no vuelve a generar/firmar. */
  xmlFirmado: string | null;
  datosOrigen: DatosDteOrigen;
  /**
   * Lo que dijo el SII al rechazarlo, tal como vino (la glosa del veredicto).
   * Null mientras no esté rechazado, y se limpia al volver a mandarlo con
   * folio nuevo. Opcional para no obligar a los que arman el documento a mano.
   */
  motivoRechazo?: string | null;
  /**
   * Cuántas veces el SII no lo recibió (rechazó la subida o el sobre entero)
   * desde la última vez que entró. De acá sale la espera antes del próximo
   * intento y el aviso al administrador (F4.5 y F4.7 del ciclo fiscal). Opcional
   * por lo mismo que `motivoRechazo`.
   *
   * Vuelve a cero cuando el SII recibe el documento (R1.4 del repaso fiscal):
   * lo que falló antes de llegar no cuenta para el rechazo del sobre entero.
   */
  intentosDeSubida?: number;
  /**
   * Cuántas veces el SII rechazó el sobre entero en que iba (RSC, RCT o RFR,
   * F4.7). Va aparte de `intentosDeSubida` porque ese vuelve a cero cada vez
   * que el SII recibe el documento, y este tiene que llegar al tope (R1.4).
   */
  rechazosDelSobreEntero?: number;
}

export interface CrearDocumentoTributario {
  tipoDte: TipoDte;
  documentoOrigenId: UniqueEntityId;
  datosOrigen: DatosDteOrigen;
}

/**
 * DTE (Documento Tributario Electrónico): la cara fiscal ante el SII de un
 * documento comercial de `ventas`. El módulo `ventas` decide QUÉ se vende; este
 * agregado gobierna CÓMO se declara (RN-01).
 *
 * Ciclo de vida SOLO hacia adelante (RN-04, RN-05):
 *
 *   pendiente ──timbrar(folio)──▶ timbrado ──marcarEnviado(trackId)──▶ enviado
 *             ──resolver(estadoFinal)──▶ aceptado | aceptado_con_reparos | rechazado
 *
 * Un folio rechazado NO se recicla (RN-21): el SII lo da por consumido. Para
 * volver a intentar el mismo caso está `volverATimbrar`: el MISMO documento
 * (un origen tiene UN documento tributario, y el índice único lo hace valer)
 * recibe un folio nuevo y vuelve a la cola de generación, y el folio anterior
 * queda registrado como anulado para que el resumen diario (RCOF) lo declare.
 * Es el punto 6.3 del plan del set: en factura el SII exige folio distinto al
 * reenviar un caso que ya conoce, y no hay razón para suponer que boleta sea
 * distinto.
 */
export class DocumentoTributario extends AggregateRoot<DocumentoTributarioProps> {
  private constructor(props: DocumentoTributarioProps, id?: UniqueEntityId) {
    super(props, id);
  }

  /** Nace en 'pendiente', sin folio ni trackId y sin eventos (recién "pasa algo" al resolver). */
  static crear(datos: CrearDocumentoTributario): DocumentoTributario {
    return new DocumentoTributario({
      tipoDte: datos.tipoDte,
      documentoOrigenId: datos.documentoOrigenId,
      estado: EstadoDte.PENDIENTE,
      folio: null,
      timbradoEn: null,
      trackId: null,
      sobreId: null,
      xmlFirmado: null,
      datosOrigen: datos.datosOrigen,
      motivoRechazo: null,
    });
  }

  /** Rehidrata desde persistencia: sin eventos ni validaciones de transición. */
  static desdePersistencia(props: DocumentoTributarioProps, id: UniqueEntityId): DocumentoTributario {
    return new DocumentoTributario(props, id);
  }

  /**
   * RN-05: timbra el DTE con un folio de un CAF vigente. Solo desde
   * 'pendiente'; el folio se asigna una única vez (RN-06). `ahora` queda como
   * `timbradoEn`: desde ese instante corre el plazo legal de envío al SII.
   */
  timbrar(folio: Folio, ahora: Date = new Date()): void {
    if (!this.props.estado.esPendiente()) {
      throw new TransicionDteInvalidaException(this.id.toString(), this.props.estado.codigo, 'timbrar');
    }
    this.props.folio = folio;
    this.props.timbradoEn = ahora;
    this.props.estado = EstadoDte.TIMBRADO;
  }

  /**
   * SALTAR FOLIO Y REEMITIR (punto 6.3 del plan del set): el documento vuelve
   * a 'timbrado' con un folio NUEVO, porque el SII exige folio distinto al
   * reenviar un caso que ya conoce. Solo desde un RECHAZO: uno aceptado, con
   * o sin reparos, ya vale ante el SII y reemitirlo dejaba dos documentos
   * válidos por la misma venta; se corrige con una nota de crédito (hallazgo
   * F4.9 del 01-12). Uno en vuelo todavía no tiene veredicto que corregir.
   *
   * Devuelve el folio QUEMADO: quien llama lo registra como anulado — en la
   * misma transacción — para que el resumen diario (RCOF) lo declare. Se
   * limpian XML, track y sobre: el documento queda como recién timbrado y el
   * cron de sobres lo vuelve a tomar solo.
   *
   * `receptor`, si viene, reemplaza los datos del cliente con que se arma el
   * documento (la boleta rechazada por un RUT mal escrito). `emisor`, si
   * viene, reemplaza los datos del negocio por los de hoy (el giro o la razón
   * social que se corrigieron después del rechazo). Registra `dte.reemitido`.
   */
  volverATimbrar(
    folio: Folio,
    cuando: Date,
    receptor: ReceptorDte | null = null,
    emisor: EmisorFiscal | null = null,
  ): Folio {
    const reemitible = this.props.estado.esRechazado() || this.props.estado.codigo === 'aceptado_con_reparos';
    if (!reemitible || this.props.folio === null) {
      throw new TransicionDteInvalidaException(
        this.id.toString(),
        this.props.estado.codigo,
        'reemitir con folio nuevo',
      );
    }
    // El aceptado con reparos YA VALE ante el SII (F4.9 del 01-12): otro folio
    // por la misma venta serían dos documentos válidos. Va con nota de crédito.
    if (this.props.estado.esAceptado()) {
      throw new DteAceptadoNoSeReemiteException(true);
    }
    const quemado = this.props.folio;
    this.props.folio = folio;
    this.props.timbradoEn = cuando;
    this.props.xmlFirmado = null;
    this.props.trackId = null;
    this.props.sobreId = null;
    this.props.motivoRechazo = null;
    this.props.intentosDeSubida = 0;
    this.props.rechazosDelSobreEntero = 0;
    this.props.estado = EstadoDte.TIMBRADO;
    // LOS DATOS DEL CLIENTE Y DEL NEGOCIO CORREGIDOS, si vienen. Es lo único
    // que se cambia: las líneas y los montos son los de la venta, que ya
    // ocurrió. El emisor es el de hoy desde el 29-11-2026: antes salía con el
    // guardado, y corregir un dato del negocio no arreglaba la rechazada. El
    // XML se vuelve a armar desde estos datos con el mismo armador de siempre;
    // acá no se toca cómo se arma.
    if (receptor !== null) {
      this.props.datosOrigen = { ...this.props.datosOrigen, receptor: { ...receptor } };
    }
    if (emisor !== null) {
      this.props.datosOrigen = { ...this.props.datosOrigen, emisor: { ...emisor } };
    }
    this.record(
      new DteReemitido(
        this.id.toString(),
        this.props.documentoOrigenId.toString(),
        this.props.tipoDte.codigo,
        folio.valor,
        quemado.valor,
        receptor !== null,
      ),
    );
    return quemado;
  }

  /**
   * Registra el XML ya firmado por el proveedor. Solo en 'timbrado' (es la
   * fase de generación, previa al envío del sobre). Re-registrar pisa el
   * anterior — inofensivo: el folio y los datos son los mismos.
   */
  registrarXmlFirmado(xmlFirmado: string): void {
    if (!this.props.estado.esTimbrado()) {
      throw new TransicionDteInvalidaException(
        this.id.toString(),
        this.props.estado.codigo,
        'registrar el XML firmado',
      );
    }
    this.props.xmlFirmado = xmlFirmado;
  }

  /**
   * ANOTA EN QUÉ SOBRE VA A VIAJAR, ANTES DE QUE VIAJE. Sigue 'timbrado': no
   * se envió nada todavía.
   *
   * Existe para que un sobre que queda 'enviando' —el proceso murió entre
   * subir el archivo y anotar la respuesta— diga QUÉ documentos pudieron
   * haber llegado al SII. Antes el vínculo se escribía recién con el envío
   * exitoso, así que la constancia era un sobre huérfano: nadie sabía qué
   * folios estaban adentro, el TTL del reclamo soltaba esos DTEs a los cinco
   * minutos y la corrida siguiente los mandaba de nuevo, en un sobre nuevo,
   * con los mismos folios.
   */
  reservarEnSobre(sobreId: UniqueEntityId): void {
    if (!this.props.estado.esTimbrado() || this.props.xmlFirmado === null) {
      throw new TransicionDteInvalidaException(
        this.id.toString(),
        this.props.estado.codigo,
        'reservar en un sobre' + (this.props.xmlFirmado === null ? ' (sin XML firmado registrado)' : ''),
      );
    }
    this.props.sobreId = sobreId;
  }

  /**
   * Suelta la reserva: ese sobre NO llegó al SII (el proveedor contestó que
   * no, o un humano lo dio por no recibido). El documento vuelve a la cola
   * para viajar en un sobre nuevo, con su XML ya generado.
   */
  soltarDelSobre(): void {
    if (!this.props.estado.esTimbrado()) {
      throw new TransicionDteInvalidaException(
        this.id.toString(),
        this.props.estado.codigo,
        'soltar la reserva del sobre',
      );
    }
    this.props.sobreId = null;
  }

  /**
   * EL SII NO LO RECIBIÓ: suma un intento y devuelve cuántos lleva. Lo llama
   * el envío cuando el SII rechaza la subida, y la consulta cuando rechaza el
   * sobre entero. El folio no se gastó: el SII no registró el documento.
   */
  registrarIntentoFallido(): number {
    this.props.intentosDeSubida = this.intentosDeSubida + 1;
    return this.props.intentosDeSubida;
  }

  /**
   * EL SII RECHAZÓ EL SOBRE ENTERO (RSC, RCT o RFR, F4.7 del ciclo fiscal): no
   * registró ningún documento, así que este vuelve a la cola con su MISMO
   * folio y su XML firmado, para viajar en el próximo sobre. Es la única
   * vuelta atrás de 'enviado', y existe porque rechazarlo gastaba un folio
   * nuevo por cada documento al reemitirlo a mano.
   */
  volverALaCola(): void {
    if (!this.props.estado.esEnviado() || this.props.xmlFirmado === null) {
      throw new TransicionDteInvalidaException(this.id.toString(), this.props.estado.codigo, 'volver a la cola');
    }
    this.props.trackId = null;
    this.props.sobreId = null;
    this.props.rechazosDelSobreEntero = this.rechazosDelSobreEntero + 1;
    this.props.estado = EstadoDte.TIMBRADO;
  }

  /**
   * RN-05: marca el envío al SII, con el TrackId del sobre en que viajó. Solo
   * desde 'timbrado' y con el XML firmado ya registrado (no existe "enviado
   * sin XML": el sobre se armó justamente con ese XML).
   */
  marcarEnviado(trackId: TrackId, sobreId: UniqueEntityId): void {
    if (!this.props.estado.esTimbrado() || this.props.xmlFirmado === null) {
      throw new TransicionDteInvalidaException(
        this.id.toString(),
        this.props.estado.codigo,
        'marcar como enviado' + (this.props.xmlFirmado === null ? ' (sin XML firmado registrado)' : ''),
      );
    }
    this.props.trackId = trackId;
    this.props.sobreId = sobreId;
    // EL SII LO RECIBIÓ: lo que falló antes (firmar, subir) ya no cuenta
    // (R1.4 del repaso fiscal). Antes una boleta que falló tres veces al
    // firmar quedaba rechazada al primer rechazo del sobre entero.
    this.props.intentosDeSubida = 0;
    this.props.estado = EstadoDte.ENVIADO;
  }

  /**
   * RN-05: registra el veredicto del SII. Solo desde 'enviado' y solo a un
   * estado FINAL (aceptado, aceptado_con_reparos o rechazado). Registra
   * `dte.aceptado` o `dte.rechazado` según corresponda.
   */
  resolver(estadoFinal: EstadoDte, glosa: string | null = null): void {
    if (!this.props.estado.esEnviado()) {
      throw new TransicionDteInvalidaException(this.id.toString(), this.props.estado.codigo, 'resolver');
    }
    if (!estadoFinal.esFinal()) {
      throw new TransicionDteInvalidaException(this.id.toString(), this.props.estado.codigo, 'resolver');
    }
    this.props.estado = estadoFinal;
    const folio = (this.props.folio as Folio).valor;
    if (estadoFinal.esRechazado()) {
      // Se guarda lo que dijo el SII: sin el motivo, al comerciante solo se le
      // podía decir "rechazada", y con eso no hay qué corregir.
      this.props.motivoRechazo = recortarMotivo(glosa);
      this.record(
        new DteRechazado(
          this.id.toString(),
          this.props.documentoOrigenId.toString(),
          this.props.tipoDte.codigo,
          folio,
          glosa,
          this.props.sobreId?.toString() ?? null,
        ),
      );
    } else {
      this.record(
        new DteAceptado(
          this.id.toString(),
          this.props.documentoOrigenId.toString(),
          this.props.tipoDte.codigo,
          folio,
          estadoFinal.codigo === 'aceptado_con_reparos',
        ),
      );
    }
  }

  get tipoDte(): TipoDte {
    return this.props.tipoDte;
  }

  get documentoOrigenId(): UniqueEntityId {
    return this.props.documentoOrigenId;
  }

  get estado(): EstadoDte {
    return this.props.estado;
  }

  get folio(): Folio | null {
    return this.props.folio;
  }

  get timbradoEn(): Date | null {
    return this.props.timbradoEn;
  }

  get trackId(): TrackId | null {
    return this.props.trackId;
  }

  get sobreId(): UniqueEntityId | null {
    return this.props.sobreId;
  }

  get xmlFirmado(): string | null {
    return this.props.xmlFirmado;
  }

  get datosOrigen(): DatosDteOrigen {
    return this.props.datosOrigen;
  }

  get intentosDeSubida(): number {
    return this.props.intentosDeSubida ?? 0;
  }

  get rechazosDelSobreEntero(): number {
    return this.props.rechazosDelSobreEntero ?? 0;
  }

  /** Lo que dijo el SII al rechazarlo. Null si no está rechazado o si el SII no dio motivo. */
  get motivoRechazo(): string | null {
    return this.props.motivoRechazo ?? null;
  }
}

/** El largo de la columna. Un motivo más largo es casi siempre una página de error entera. */
const LARGO_DEL_MOTIVO = 400;

function recortarMotivo(glosa: string | null): string | null {
  const limpio = (glosa ?? '').replace(/\s+/g, ' ').trim();
  if (limpio === '') return null;
  return limpio.length <= LARGO_DEL_MOTIVO ? limpio : `${limpio.slice(0, LARGO_DEL_MOTIVO - 1)}…`;
}
