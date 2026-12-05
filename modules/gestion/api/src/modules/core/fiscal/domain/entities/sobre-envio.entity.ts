import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TrackId } from '../value-objects/track-id.vo';
import { TransicionSobreInvalidaException } from '../../fiscal.exceptions';

/**
 * El SII exige envelopes distintos según el documento: EnvioBOLETA (39/41,
 * máx. 500 por sobre) y EnvioDTE (33/34/52/56/61, máx. 2.000). No se mezclan.
 */
export type TipoSobre = 'boleta' | 'dte';

/**
 * `enviando`: la fila existe pero el proveedor todavía no contestó — es la
 * constancia PREVIA a la llamada de red (P4): un sobre que quede 'enviando'
 * para siempre es la marca honesta de un envío que PUDO haber llegado al SII
 * sin que el sistema alcanzara a anotarlo.
 * `enviado`: el proveedor lo recibió y dio TrackId; falta el veredicto del SII.
 * `fallido`: el proveedor rechazó/cortó la subida — sus DTEs volvieron a la
 * cola y viajarán en un sobre NUEVO; este queda como rastro del intento.
 * `resuelto`: el SII se pronunció y el veredicto ya se aplicó a sus DTEs.
 * `sin_respuesta`: se agotó el tope de consultas sin veredicto; requiere
 * intervención (endpoint de re-consulta) — sus DTEs siguen 'enviado'.
 */
export type EstadoSobre = 'enviando' | 'enviado' | 'fallido' | 'resuelto' | 'sin_respuesta';

/** Contadores que devuelve el SII al consultar el estado del envío. */
export interface VeredictoSobre {
  aceptados: number;
  rechazados: number;
  reparos: number;
}

export interface SobreEnvioProps {
  tipoSobre: TipoSobre;
  /** RUT del emisor de TODOS los DTEs del sobre (el SII exige un solo RUT y una sola firma por sobre). */
  rutEmisor: string;
  /** Null hasta que el proveedor conteste la subida (`registrarEnvio`). */
  trackId: TrackId | null;
  estado: EstadoSobre;
  cantidadDocumentos: number;
  enviadoEn: Date;
  /** Cuántas veces se consultó el estado al proveedor (para el tope de reintentos). */
  intentosConsulta: number;
  /** El cron de veredictos solo consulta sobres cuya próxima consulta ya venció: acá vive el pacing, no en la frecuencia del cron. */
  proximaConsultaEn: Date;
  ultimaConsultaEn: Date | null;
  veredicto: VeredictoSobre | null;
  glosa: string | null;
}

export interface CrearSobreEnvio {
  tipoSobre: TipoSobre;
  rutEmisor: string;
  cantidadDocumentos: number;
  enviadoEn: Date;
  primeraConsultaEn: Date;
}

/**
 * Unidad de ENVÍO y VEREDICTO ante el SII (Track G2): un sobre agrupa N DTEs
 * de un mismo tenant y tipo de envelope bajo un único TrackId. Nace ANTES de
 * la llamada al proveedor, en 'enviando' y sin track (P4): el envío se anota
 * antes de viajar, porque un crash entre la subida y el guardado dejaba al
 * SII con un sobre que el sistema no registró en ninguna parte, y la corrida
 * siguiente mandaba los mismos folios en un segundo sobre. Si el envío falla
 * con respuesta, pasa a 'fallido' y los DTEs siguen 'timbrado', reintentables
 * en un sobre nuevo. Consultar el estado de un sobre cuesta UNA llamada al
 * proveedor y cubre a todos sus DTEs — de ahí el ahorro frente a pollear DTE
 * por DTE.
 */
export class SobreEnvio extends AggregateRoot<SobreEnvioProps> {
  private constructor(props: SobreEnvioProps, id?: UniqueEntityId) {
    super(props, id);
  }

  /** Nace 'enviando', SIN track: la constancia previa a la subida. `enviadoEn` es el momento del intento. */
  static crear(datos: CrearSobreEnvio): SobreEnvio {
    return new SobreEnvio({
      tipoSobre: datos.tipoSobre,
      rutEmisor: datos.rutEmisor,
      trackId: null,
      estado: 'enviando',
      cantidadDocumentos: datos.cantidadDocumentos,
      enviadoEn: datos.enviadoEn,
      intentosConsulta: 0,
      proximaConsultaEn: datos.primeraConsultaEn,
      ultimaConsultaEn: null,
      veredicto: null,
      glosa: null,
    });
  }

  /** Rehidrata desde persistencia: sin eventos ni validaciones de transición. */
  static desdePersistencia(props: SobreEnvioProps, id: UniqueEntityId): SobreEnvio {
    return new SobreEnvio(props, id);
  }

  /** El proveedor recibió el sobre y dio número de seguimiento. */
  registrarEnvio(trackId: TrackId): void {
    if (this.props.estado !== 'enviando') {
      throw new TransicionSobreInvalidaException(this.id.toString(), this.props.estado, 'registrar el envío');
    }
    this.props.trackId = trackId;
    this.props.estado = 'enviado';
  }

  /**
   * La subida falló CON respuesta (el proveedor cortó o rechazó): el sobre
   * queda como rastro del intento y sus DTEs vuelven a la cola. Lo que NO pasa
   * por acá es el crash sin respuesta — ese sobre queda 'enviando' para
   * siempre, que es exactamente la marca de "esto pudo haber llegado".
   */
  marcarFallido(glosa: string): void {
    if (this.props.estado !== 'enviando') {
      throw new TransicionSobreInvalidaException(this.id.toString(), this.props.estado, 'marcar fallido');
    }
    this.props.estado = 'fallido';
    this.props.glosa = glosa;
  }

  /** El SII aún no se pronuncia: cuenta el intento y reagenda la próxima consulta. */
  registrarConsultaEnProceso(ahora: Date, proximaConsultaEn: Date): void {
    this.exigirEnviado('registrar una consulta en proceso');
    this.props.intentosConsulta += 1;
    this.props.ultimaConsultaEn = ahora;
    this.props.proximaConsultaEn = proximaConsultaEn;
  }

  /**
   * Corre la próxima consulta a `hasta` sin contar un intento: es el candado
   * de la corrida que lo va a consultar (`SobreEnvioRepository.reclamarParaConsulta`).
   */
  reservarConsultaHasta(hasta: Date): void {
    this.exigirEnviado('reservar la consulta');
    this.props.proximaConsultaEn = hasta;
  }

  /** Veredicto del SII recibido y aplicado a los DTEs del sobre. */
  resolver(veredicto: VeredictoSobre, glosa: string | null, ahora: Date): void {
    this.exigirEnviado('resolver');
    this.props.intentosConsulta += 1;
    this.props.ultimaConsultaEn = ahora;
    this.props.veredicto = veredicto;
    this.props.glosa = glosa;
    this.props.estado = 'resuelto';
  }

  /**
   * Tope de consultas agotado sin veredicto: deja de pollearse solo. También
   * cuando el SII contestó algo que no deja decidir (F4.6 y F4.8): ahí va su
   * `glosa`, para que quien revise sepa qué dijo.
   */
  agotarReintentos(glosa?: string): void {
    this.exigirEnviado('agotar los reintentos');
    this.props.estado = 'sin_respuesta';
    if (glosa !== undefined) this.props.glosa = glosa;
  }

  /**
   * Reabre un sobre 'sin_respuesta' para que el cron vuelva a consultarlo
   * (acción admin). Borra la glosa de la consulta anterior (hallazgo R2.7 del
   * ciclo fiscal, 02-12-2026): si la nueva ronda también se agota sin
   * veredicto, la pantalla mostraba lo que el SII dijo la vez pasada como si
   * fuera de ahora.
   */
  reabrirParaConsulta(ahora: Date): void {
    if (this.props.estado !== 'sin_respuesta') {
      throw new TransicionSobreInvalidaException(this.id.toString(), this.props.estado, 'reabrir para consulta');
    }
    this.props.estado = 'enviado';
    this.props.intentosConsulta = 0;
    this.props.proximaConsultaEn = ahora;
    this.props.glosa = null;
  }

  /**
   * EL ENVÍO EN REVISIÓN NO LLEGÓ (F5.5): alguien lo revisó con el SII y el SII
   * no lo procesó (106, VOF). Queda 'fallido' como rastro, con el motivo y lo
   * que había dicho el SII; sus documentos vuelven a la cola. Solo un sobre en
   * revisión: 'sin_respuesta' con glosa.
   */
  descartarTrasRevision(motivo: string): void {
    if (this.props.estado !== 'sin_respuesta' || this.props.glosa === null) {
      throw new TransicionSobreInvalidaException(this.id.toString(), this.props.estado, 'darlo por no procesado');
    }
    this.props.estado = 'fallido';
    this.props.glosa = `${motivo} (el SII había dicho: ${this.props.glosa})`;
  }

  private exigirEnviado(operacion: string): void {
    if (this.props.estado !== 'enviado') {
      throw new TransicionSobreInvalidaException(this.id.toString(), this.props.estado, operacion);
    }
  }

  get tipoSobre(): TipoSobre {
    return this.props.tipoSobre;
  }

  esBoleta(): boolean {
    return this.props.tipoSobre === 'boleta';
  }

  get rutEmisor(): string {
    return this.props.rutEmisor;
  }

  get trackId(): TrackId | null {
    return this.props.trackId;
  }

  get estado(): EstadoSobre {
    return this.props.estado;
  }

  get cantidadDocumentos(): number {
    return this.props.cantidadDocumentos;
  }

  get enviadoEn(): Date {
    return this.props.enviadoEn;
  }

  get intentosConsulta(): number {
    return this.props.intentosConsulta;
  }

  get proximaConsultaEn(): Date {
    return this.props.proximaConsultaEn;
  }

  get ultimaConsultaEn(): Date | null {
    return this.props.ultimaConsultaEn;
  }

  get veredicto(): VeredictoSobre | null {
    return this.props.veredicto;
  }

  get glosa(): string | null {
    return this.props.glosa;
  }
}
