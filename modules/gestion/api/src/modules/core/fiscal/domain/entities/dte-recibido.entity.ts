import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';

/**
 * UN DOCUMENTO QUE OTRO LE EMITIÓ AL NEGOCIO.
 *
 * Hasta acá el sistema solo sabía emitir. Esto es la otra mitad: la factura que
 * le llega al comerciante de su proveedor, por correo, y que está obligado a
 * contestar. Mientras no la conteste corre el plazo de la Ley 19.983, y a los
 * ocho días corridos se da por aceptada sola.
 *
 * POR QUÉ SE GUARDA EL XML COMPLETO: es el documento. La representación
 * impresa, el monto y hasta el emisor se pueden recalcular; el archivo firmado
 * no se puede reconstruir, y es lo único que prueba qué fue lo que llegó.
 *
 * EL ESTADO DE RECEPCIÓN ES EL DEL SII, no uno nuestro: 0 recibido, 1 error de
 * firma, 2 y 3 RUT que no corresponde, 4 repetido. Se guarda el número tal cual
 * porque es lo que se le contestó al emisor, y tiene que poder repetirse igual
 * si vuelve a preguntar.
 */
export interface DteRecibidoProps {
  tipoDte: number;
  folio: number;
  rutEmisor: string;
  razonSocialEmisor: string | null;
  rutReceptor: string;
  montoTotal: number;
  /** La fecha de emisión del documento, 'AAAA-MM-DD'. */
  fechaEmision: string;
  /** El `ID` del `<SetDTE>` del envío que lo trajo. */
  envioId: string;
  nombreArchivo: string;
  xml: string;
  estadoRecepcion: number;
  recibidoEn: Date;
  /** Cuándo se le contestó al emisor. Null mientras no se contestó. */
  respondidoEn: Date | null;
  /** A quién contestarle: el remitente del correo que lo trajo (F5.6). */
  correoRemitente: string | null;
  /** El código con que se acusó el envío; la respuesta comercial lo repite (F5.6). */
  codigoEnvio: number | null;
  /**
   * LO QUE DECIDIÓ EL ADMINISTRADOR (F5.6 del ciclo fiscal). Null mientras no
   * decide: antes el sistema aceptaba solo y firmaba un "ACEPTADO" a toda
   * factura que llegaba. Ahora la aceptación o el reclamo los decide alguien.
   */
  decisionComercial: DecisionComercial | null;
  motivoDecision: string | null;
  decididoEn: Date | null;
}

export type DecisionComercial = 'aceptado' | 'reclamado';

export class DteRecibido extends AggregateRoot<DteRecibidoProps> {
  private constructor(props: DteRecibidoProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(
    props: Omit<
      DteRecibidoProps,
      'respondidoEn' | 'correoRemitente' | 'codigoEnvio' | 'decisionComercial' | 'motivoDecision' | 'decididoEn'
    > &
      Partial<Pick<DteRecibidoProps, 'correoRemitente' | 'codigoEnvio'>>,
  ): DteRecibido {
    return new DteRecibido({
      ...props,
      respondidoEn: null,
      correoRemitente: props.correoRemitente ?? null,
      codigoEnvio: props.codigoEnvio ?? null,
      decisionComercial: null,
      motivoDecision: null,
      decididoEn: null,
    });
  }

  static reconstituir(props: DteRecibidoProps, id: UniqueEntityId): DteRecibido {
    return new DteRecibido(props, id);
  }

  get tipoDte(): number {
    return this.props.tipoDte;
  }

  get folio(): number {
    return this.props.folio;
  }

  get rutEmisor(): string {
    return this.props.rutEmisor;
  }

  get montoTotal(): number {
    return this.props.montoTotal;
  }

  get xml(): string {
    return this.props.xml;
  }

  get estadoRecepcion(): number {
    return this.props.estadoRecepcion;
  }

  get respondidoEn(): Date | null {
    return this.props.respondidoEn;
  }

  get razonSocialEmisor(): string | null {
    return this.props.razonSocialEmisor;
  }

  get rutReceptor(): string {
    return this.props.rutReceptor;
  }

  get fechaEmision(): string {
    return this.props.fechaEmision;
  }

  get envioId(): string {
    return this.props.envioId;
  }

  get nombreArchivo(): string {
    return this.props.nombreArchivo;
  }

  get recibidoEn(): Date {
    return this.props.recibidoEn;
  }

  get correoRemitente(): string | null {
    return this.props.correoRemitente;
  }

  get codigoEnvio(): number | null {
    return this.props.codigoEnvio;
  }

  get decisionComercial(): DecisionComercial | null {
    return this.props.decisionComercial;
  }

  get motivoDecision(): string | null {
    return this.props.motivoDecision;
  }

  get decididoEn(): Date | null {
    return this.props.decididoEn;
  }

  /** Solo se acepta o se reclama lo que llegó bien y todavía nadie decidió. */
  sePuedeDecidir(): boolean {
    return this.props.estadoRecepcion === 0 && this.props.decisionComercial === null;
  }

  /** Se le contestó al emisor: acuse del envío y, si correspondía, aceptación. */
  marcarRespondido(cuando: Date): void {
    this.props.respondidoEn = cuando;
  }
}
