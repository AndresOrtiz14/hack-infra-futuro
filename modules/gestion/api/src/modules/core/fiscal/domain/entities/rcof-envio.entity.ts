import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';

/**
 * UN ENVÍO DEL RESUMEN DE VENTAS DIARIAS (el ex Reporte de Consumo de Folios).
 *
 * Todos los días hay que contarle al SII cuántas boletas se emitieron, con qué
 * folios y por qué monto. No es un DTE: no lleva folio propio ni timbre, y el
 * archivo es el documento. Pero sí deja rastro — track id, veredicto — y ese
 * rastro es esta entidad.
 *
 * POR QUÉ SE GUARDA EL XML COMPLETO: la firma cubre cada byte. Si el SII no
 * contesta y hay que reenviar EL MISMO reporte, tiene que salir idéntico;
 * reconstruirlo cambiaría el momento de la firma y sería otro documento. Y si
 * el SII lo rechaza, el XML exacto que vio es la única evidencia útil para
 * entender por qué.
 *
 * LA SECUENCIA: 1 es el primer envío del día. Un reenvío CORREGIDO (tras un
 * rechazo) va con secuencia + 1 — así lo exige el esquema del SII — y por eso
 * un día puede tener varias filas.
 *
 * 'enviando' EXISTE PARA QUE EL ENVÍO SE ANOTE ANTES DE VIAJAR (P4+P5): la
 * fila nace ANTES de subir el archivo, reservando el día contra el índice
 * único de "en vuelo", y recién con la respuesta del SII pasa a 'enviado' con
 * su track. Antes se subía primero y se anotaba después: un corte entre las
 * dos cosas dejaba al SII con un reporte que el sistema no registró en
 * ninguna parte — nadie consultaba su veredicto y la corrida siguiente lo
 * mandaba DE NUEVO con la misma secuencia. Una fila que queda 'enviando' es
 * la marca honesta de "esto PUDO haber llegado": pasada una gracia se da por
 * perdida y el día se reenvía con la secuencia siguiente, que para el SII es
 * un reenvío corregido, no un duplicado.
 */
export type EstadoRcof = 'enviando' | 'enviado' | 'aceptado' | 'rechazado';

export interface RcofEnvioProps {
  /** El día chileno reportado, 'AAAA-MM-DD'. */
  dia: string;
  secuencia: number;
  /** Null mientras el SII no contestó la subida ('enviando', o dado por perdido). */
  trackId: string | null;
  xml: string;
  estado: EstadoRcof;
  glosa: string | null;
  enviadoEn: Date;
  resueltoEn: Date | null;
}

export class RcofEnvio extends AggregateRoot<RcofEnvioProps> {
  private constructor(props: RcofEnvioProps, id?: UniqueEntityId) {
    super(props, id);
  }

  /** Nace 'enviando', SIN track: es la reserva del día, previa a la subida. `enviadoEn` es el momento del intento. */
  static crear(datos: { dia: string; secuencia: number; xml: string; enviadoEn: Date }): RcofEnvio {
    return new RcofEnvio({
      dia: datos.dia,
      secuencia: datos.secuencia,
      trackId: null,
      xml: datos.xml,
      estado: 'enviando',
      glosa: null,
      enviadoEn: datos.enviadoEn,
      resueltoEn: null,
    });
  }

  static reconstituir(props: RcofEnvioProps, id: UniqueEntityId): RcofEnvio {
    return new RcofEnvio(props, id);
  }

  /** El SII recibió el archivo y dio número de seguimiento: la reserva se vuelve envío. */
  marcarEnviado(trackId: string, cuando: Date): void {
    if (this.props.estado !== 'enviando') {
      return; // Ya se marcó (reintento tardío): no hay nada que agregar.
    }
    this.props.trackId = trackId;
    this.props.enviadoEn = cuando;
    this.props.estado = 'enviado';
  }

  /**
   * La subida quedó sin respuesta conocida (crash o timeout entre subir y
   * anotar) y pasó la gracia: se cierra como rechazado para que el día vuelva
   * a enviarse con la SECUENCIA SIGUIENTE — si el SII sí lo había recibido, el
   * reenvío con secuencia + 1 lo reemplaza (es el mecanismo normal de
   * corrección), no lo duplica.
   */
  darPorPerdido(glosa: string, cuando: Date): void {
    if (this.props.estado !== 'enviando') {
      return;
    }
    this.props.estado = 'rechazado';
    this.props.glosa = glosa;
    this.props.resueltoEn = cuando;
  }

  aceptar(glosa: string, cuando: Date): void {
    this.resolver('aceptado', glosa, cuando);
  }

  rechazar(glosa: string, cuando: Date): void {
    this.resolver('rechazado', glosa, cuando);
  }

  private resolver(estado: EstadoRcof, glosa: string, cuando: Date): void {
    if (this.props.estado !== 'enviado') {
      // Un veredicto no se pisa: si el SII ya se pronunció, la reconsulta que
      // llega tarde no tiene nada que agregar.
      return;
    }
    this.props.estado = estado;
    this.props.glosa = glosa;
    this.props.resueltoEn = cuando;
  }

  get dia(): string {
    return this.props.dia;
  }

  get secuencia(): number {
    return this.props.secuencia;
  }

  get trackId(): string | null {
    return this.props.trackId;
  }

  get xml(): string {
    return this.props.xml;
  }

  get estado(): EstadoRcof {
    return this.props.estado;
  }

  get glosa(): string | null {
    return this.props.glosa;
  }

  get enviadoEn(): Date {
    return this.props.enviadoEn;
  }

  get resueltoEn(): Date | null {
    return this.props.resueltoEn;
  }
}
