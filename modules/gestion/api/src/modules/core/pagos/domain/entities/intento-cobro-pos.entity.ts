import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { EstadoIntentoPos } from '../value-objects/estado-intento-pos.vo';
import { MedioPagoPos } from '../value-objects/medio-pago-pos.vo';
import { TarjetaDelCobro, tarjetaSiHayDatos } from '../value-objects/tarjeta-del-cobro';
import { ResultadoProveedor } from '../ports/proveedor-terminal.port';
import { DatosDelPagoPos, PagoPosAprobadoEvent } from '../events/pago-pos-aprobado.event';
import { PagoPosRechazadoEvent } from '../events/pago-pos-rechazado.event';
import { PagoPosSinVentaEvent } from '../events/pago-pos-sin-venta.event';
import {
  CancelarEnLaMaquinaException,
  MontoCobroPosInvalidoException,
  TransicionIntentoPosInvalidaException,
} from '../../pagos.exceptions';

/**
 * Mientras un intento `pendiente` sea más nuevo que esto, su envío puede
 * seguir andando (los adaptadores cortan a los 15 s): ninguna consulta lo toca,
 * para no pisar al pedido que lo está mandando.
 */
export const SEGUNDOS_DE_ENVIO_EN_CURSO = 30;

/** Lo que se muestra cuando el proveedor rechaza sin decir por qué. */
export const MOTIVO_DE_RECHAZO_POR_DEFECTO = 'La máquina informó que el pago no se hizo';

/** Lo que dice la bandeja cuando nadie supo por qué la venta no quedó hecha (el barrido solo ve que no). */
export const MOTIVO_SIN_VENTA_POR_DEFECTO = 'La máquina cobró, pero la venta no quedó emitida.';

/** El pago tardío de un cobro cancelado, cuando la venta ya se estaba cobrando con otro. */
export const MOTIVO_PAGADO_DOS_VECES =
  'El cliente pagó en la máquina un cobro que se había cancelado, y la venta ya tenía otro cobro: devuélvele este pago.';

/** El motivo de la bandeja cuando la máquina aprobó otro monto que el del cobro (P23). */
export function motivoPorOtroMonto(cobrado: number, pedido: Money): string {
  return (
    `La máquina cobró ${Money.desdePesos(cobrado).toString()} y la venta suma ${pedido.toString()}: ` +
    'no se emitió la boleta. Devuélvele el pago al cliente y cóbrale de nuevo.'
  );
}

/** Dónde se cancela un cobro vivo (§13.3). */
export type DondeCancelar = 'aqui' | 'en_la_maquina';

export interface IntentoCobroPosProps {
  terminalId: UniqueEntityId;
  /** Venta que se está cobrando. `null` solo en el cobro de prueba de una máquina. */
  ventaId: UniqueEntityId | null;
  /** Sale de la venta en el servidor, nunca de la pantalla (M0-RF3). */
  monto: Money;
  /** Preferencia de la caja. `null` = la elige el cliente en la máquina. */
  medioPago: MedioPagoPos | null;
  descripcion: string | null;
  estado: EstadoIntentoPos;
  /**
   * Id que el proveedor le puso al cobro al aceptarlo (el order id de
   * Mercado Pago). Con él se le pregunta y se le cancela; TUU no asigna uno
   * (consulta por la clave de idempotencia) y acá queda null.
   */
  referenciaProveedor: string | null;
  /** Por qué no se cobró, ya traducido para la persona. */
  motivoRechazo: string | null;
  /** M0-RF5: el local, la caja del turno y quién lo mandó. `null` en los intentos viejos. */
  sucursalId: UniqueEntityId | null;
  cajaId: UniqueEntityId | null;
  usuarioId: UniqueEntityId | null;
  /** La tarjeta con que pagó el cliente, según la máquina. */
  tarjeta: TarjetaDelCobro | null;
  /** El código de autorización del pago aprobado. */
  autorizacion: string | null;
  /** La respuesta cruda del proveedor al resolverse: material de conciliación. */
  respuestaProveedor: Record<string, unknown> | null;
  creado: Date;
  /** Cuándo la caja deja de esperar y lo da por expirado. */
  vence: Date;
  /** La última vez que se le preguntó al proveedor (para no preguntarle de más, NF-4). */
  consultadoEn: Date | null;
  /** Cuándo llegó a un estado final. */
  resueltoEn: Date | null;
  /** M0-RF6: cuándo el barrido miró si la venta del aprobado quedó hecha. */
  ventaRevisadaEn: Date | null;
  /** M0-RF6: desde cuándo está en la bandeja de cobros sin venta. */
  sinVentaDesde: Date | null;
  /**
   * Por qué la venta no se completó sola, en palabras para la persona (una
   * factura sin los datos del cliente, la venta anulada en el medio). `null`
   * mientras no está en la bandeja.
   */
  motivoSinVenta: string | null;
  /** M0-RF4: la versión con que se leyó. Se guarda solo si nadie la cambió. */
  version: number;
}

export interface IniciarIntentoParams {
  /**
   * Id fijado por el que llama: un reintento con el mismo id es EL MISMO
   * intento. Además viaja al proveedor como clave de idempotencia, así
   * tampoco el proveedor cobra dos veces.
   */
  id?: UniqueEntityId;
  terminalId: UniqueEntityId;
  ventaId: UniqueEntityId | null;
  monto: Money;
  medioPago: MedioPagoPos | null;
  descripcion: string | null;
  sucursalId: UniqueEntityId;
  cajaId: UniqueEntityId | null;
  usuarioId: UniqueEntityId | null;
  creado: Date;
  vence: Date;
}

/**
 * Un cobro mandado a una máquina, desde que la caja lo dispara hasta que la
 * máquina responde. Es el registro que une la venta con lo que diga el
 * proveedor, y al aprobarse o rechazarse larga el evento para el resto del
 * sistema.
 *
 * Regla que manda (M0-RN1): el pago real manda. Mientras está vivo, lo que
 * diga el proveedor se aplica, aunque la caja ya se haya cansado de esperar.
 */
export class IntentoCobroPos extends AggregateRoot<IntentoCobroPosProps> {
  private constructor(props: IntentoCobroPosProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static iniciar(params: IniciarIntentoParams): IntentoCobroPos {
    if (params.monto.esNegativo() || params.monto.esCero()) {
      throw new MontoCobroPosInvalidoException(params.monto.pesos);
    }
    return new IntentoCobroPos(
      {
        terminalId: params.terminalId,
        ventaId: params.ventaId,
        monto: params.monto,
        medioPago: params.medioPago,
        descripcion: params.descripcion,
        estado: EstadoIntentoPos.PENDIENTE,
        referenciaProveedor: null,
        motivoRechazo: null,
        sucursalId: params.sucursalId,
        cajaId: params.cajaId,
        usuarioId: params.usuarioId,
        tarjeta: null,
        autorizacion: null,
        respuestaProveedor: null,
        creado: params.creado,
        vence: params.vence,
        consultadoEn: null,
        resueltoEn: null,
        ventaRevisadaEn: null,
        sinVentaDesde: null,
        motivoSinVenta: null,
        version: 0,
      },
      params.id,
    );
  }

  static desdePersistencia(props: IntentoCobroPosProps, id: UniqueEntityId): IntentoCobroPos {
    return new IntentoCobroPos(props, id);
  }

  /**
   * Aplica lo que respondió el proveedor, al enviar o al consultar. Un intento
   * vivo acepta cualquier respuesta; uno final no acepta ninguna.
   */
  aplicarRespuesta(respuesta: ResultadoProveedor, ahora: Date): void {
    switch (respuesta.estado) {
      case 'aprobado':
        this.aprobar(respuesta, ahora);
        return;
      case 'rechazado':
        this.rechazar(respuesta.motivoRechazo ?? MOTIVO_DE_RECHAZO_POR_DEFECTO, ahora, respuesta);
        return;
      case 'cancelado':
        this.marcarCanceladoPorElProveedor(ahora, respuesta);
        return;
      case 'en_terminal':
        this.marcarEnTerminal(respuesta.referenciaProveedor ?? null);
        return;
      case 'sin_respuesta':
        this.marcarSinRespuesta();
        return;
    }
  }

  /**
   * El proveedor tiene el cobro: la máquina lo muestra o lo está por mostrar.
   * Un `expirado` sigue expirado (la caja ya se cansó de esperar), pero guarda
   * la referencia para poder seguir preguntando.
   */
  marcarEnTerminal(referenciaProveedor: string | null): void {
    this.exigirVivo('en_terminal');
    this.guardarReferencia(referenciaProveedor);
    if (this.props.estado.equals(EstadoIntentoPos.PENDIENTE) || this.props.estado.equals(EstadoIntentoPos.SIN_RESPUESTA)) {
      this.props.estado = EstadoIntentoPos.EN_TERMINAL;
    }
  }

  /**
   * M0-RF2: no se sabe si la máquina lo tiene (el envío se cortó o tardó, o el
   * proveedor pide mirar la máquina). Nunca es un rechazo: se sigue preguntando.
   */
  marcarSinRespuesta(): void {
    this.exigirVivo('sin_respuesta');
    if (this.props.estado.equals(EstadoIntentoPos.PENDIENTE) || this.props.estado.equals(EstadoIntentoPos.EN_TERMINAL)) {
      this.props.estado = EstadoIntentoPos.SIN_RESPUESTA;
    }
  }

  /**
   * El proveedor dice que se pagó. Si además dice cuánto, y no es lo que se le
   * pidió (P23), el pago igual quedó hecho y no se bota, pero tampoco completa
   * la venta: una boleta por $6.990 pagada con $1 no puede salir. Entra directo
   * a la bandeja de cobros sin venta, con lo que cobró la máquina en el motivo
   * y su aviso al dueño.
   */
  aprobar(respuesta: ResultadoProveedor, ahora: Date): void {
    this.exigirVivo('aprobado');
    this.quedarAprobado(respuesta, ahora);
  }

  private quedarAprobado(respuesta: ResultadoProveedor, ahora: Date): void {
    this.props.estado = EstadoIntentoPos.APROBADO;
    this.props.resueltoEn = ahora;
    this.guardarReferencia(respuesta.referenciaProveedor ?? null);
    this.props.tarjeta = tarjetaSiHayDatos(respuesta.tarjeta);
    this.props.autorizacion = respuesta.autorizacion ?? null;
    this.props.respuestaProveedor = respuesta.respuesta ?? null;
    const cobrado = respuesta.montoPesos;
    if (cobrado !== undefined && cobrado !== this.props.monto.pesos && this.props.ventaId !== null) {
      this.props.ventaRevisadaEn = ahora;
      this.props.sinVentaDesde = ahora;
      this.props.motivoSinVenta = motivoPorOtroMonto(cobrado, this.props.monto);
      this.record(
        new PagoPosSinVentaEvent(
          this.id.toString(),
          this.props.ventaId.toString(),
          this.props.terminalId.toString(),
          this.props.sucursalId?.toString() ?? null,
          this.props.monto.pesos,
          ahora,
          ahora,
          this.props.motivoSinVenta,
        ),
      );
      return;
    }
    this.record(new PagoPosAprobadoEvent(this.datosDelPago(), ahora));
  }

  rechazar(motivo: string, ahora: Date, respuesta?: ResultadoProveedor): void {
    this.exigirVivo('rechazado');
    this.props.estado = EstadoIntentoPos.RECHAZADO;
    this.props.resueltoEn = ahora;
    this.props.motivoRechazo = motivo.slice(0, 300);
    this.guardarReferencia(respuesta?.referenciaProveedor ?? null);
    this.props.respuestaProveedor = respuesta?.respuesta ?? this.props.respuestaProveedor;
    this.record(new PagoPosRechazadoEvent(this.datosDelPago(), this.props.motivoRechazo, ahora));
  }

  /** La máquina o el proveedor informan que el cobro se canceló (en la máquina, o venció allá). */
  marcarCanceladoPorElProveedor(ahora: Date, respuesta?: ResultadoProveedor): void {
    this.exigirVivo('cancelado');
    this.props.estado = EstadoIntentoPos.CANCELADO;
    this.props.resueltoEn = ahora;
    this.props.respuestaProveedor = respuesta?.respuesta ?? this.props.respuestaProveedor;
  }

  /**
   * La persona desiste (principio 6: cancelar donde se puede). Aquí solo si el
   * cobro NO está en la máquina: si la máquina lo tiene, sacarlo de HiGestio
   * dejaría al cliente pagando un cobro que el sistema ya no espera.
   *
   * `laMaquinaLoConfirma`: el proveedor acaba de responder que lo tiene (vale
   * también para un `expirado`, que localmente ya no dice dónde está).
   */
  cancelar(ahora: Date, opciones: { laMaquinaLoConfirma: boolean }): void {
    this.exigirVivo('cancelado');
    if (this.props.estado.equals(EstadoIntentoPos.EN_TERMINAL) || opciones.laMaquinaLoConfirma) {
      throw new CancelarEnLaMaquinaException();
    }
    this.props.estado = EstadoIntentoPos.CANCELADO;
    this.props.resueltoEn = ahora;
  }

  /**
   * ¿Puede llegar todavía el pago de este cobro cancelado? Sí, mientras nadie
   * haya anotado que llegó: la caja lo canceló, pero el cliente pudo alcanzar
   * a pagar en la máquina (el agente no contestó, o Mercado Pago no soltó la
   * orden a tiempo).
   */
  esperaUnPagoTardio(): boolean {
    return this.props.estado.equals(EstadoIntentoPos.CANCELADO) && this.props.sinVentaDesde === null;
  }

  /**
   * EL PROVEEDOR DICE QUE SE PAGÓ UN COBRO QUE ACÁ YA SE HABÍA CANCELADO.
   *
   * El pago real manda (M0-RN1), también después de cancelar: la plata ya
   * salió de la cuenta del cliente y no se puede botar.
   *
   * - Si la venta no tiene otro cobro, el intento queda aprobado y larga
   *   `pago-pos.aprobado`: la venta se completa sola si todavía se puede (sigue
   *   en borrador y suma lo mismo), y si no, entra a la bandeja con su motivo.
   * - Si la venta ya tiene otro cobro vivo o aprobado, este no puede quedar
   *   aprobado (una venta, un cobro). Sigue cancelado, pero con lo que informó
   *   la máquina, y entra directo a la bandeja con su aviso: al cliente se le
   *   cobró dos veces y hay que devolverle uno.
   */
  aprobarDespuesDeCancelar(respuesta: ResultadoProveedor, ahora: Date, opciones: { ventaConOtroCobro: boolean }): void {
    if (!this.esperaUnPagoTardio()) {
      throw new TransicionIntentoPosInvalidaException(this.props.estado.codigo, 'aprobado');
    }
    if (!opciones.ventaConOtroCobro || this.props.ventaId === null) {
      this.quedarAprobado(respuesta, ahora);
      return;
    }
    this.props.resueltoEn = ahora;
    this.guardarReferencia(respuesta.referenciaProveedor ?? null);
    this.props.tarjeta = tarjetaSiHayDatos(respuesta.tarjeta);
    this.props.autorizacion = respuesta.autorizacion ?? null;
    this.props.respuestaProveedor = respuesta.respuesta ?? this.props.respuestaProveedor;
    this.props.ventaRevisadaEn = ahora;
    this.props.sinVentaDesde = ahora;
    this.props.motivoSinVenta = MOTIVO_PAGADO_DOS_VECES;
    this.record(
      new PagoPosSinVentaEvent(
        this.id.toString(),
        this.props.ventaId.toString(),
        this.props.terminalId.toString(),
        this.props.sucursalId?.toString() ?? null,
        this.props.monto.pesos,
        ahora,
        ahora,
        this.props.motivoSinVenta,
      ),
    );
  }

  /**
   * Venció la espera local sin respuesta final. No es final: la próxima
   * consulta al proveedor puede resolverlo igual.
   */
  expirarSiVencio(ahora: Date): boolean {
    if (!this.props.estado.estaVivo() || this.props.estado.equals(EstadoIntentoPos.EXPIRADO)) {
      return false;
    }
    if (ahora < this.props.vence) {
      return false;
    }
    this.props.estado = EstadoIntentoPos.EXPIRADO;
    return true;
  }

  /** Recién creado y todavía `pendiente`: el pedido que lo manda puede seguir esperando al proveedor. */
  seEstaMandando(ahora: Date): boolean {
    return (
      this.props.estado.equals(EstadoIntentoPos.PENDIENTE) &&
      ahora.getTime() - this.props.creado.getTime() < SEGUNDOS_DE_ENVIO_EN_CURSO * 1_000
    );
  }

  /** ¿Ya pasó el mínimo desde la última pregunta al proveedor? */
  tocaConsultar(ahora: Date, segundosEntreConsultas: number): boolean {
    return (
      this.props.consultadoEn === null ||
      ahora.getTime() - this.props.consultadoEn.getTime() >= segundosEntreConsultas * 1_000
    );
  }

  registrarConsulta(ahora: Date): void {
    this.props.consultadoEn = ahora;
  }

  /** §13.3: si todavía no llegó a la máquina se cancela aquí; si llegó, en la máquina. */
  dondeCancelar(): DondeCancelar | null {
    if (!this.props.estado.estaVivo()) {
      return null;
    }
    return this.props.estado.equals(EstadoIntentoPos.EN_TERMINAL) ? 'en_la_maquina' : 'aqui';
  }

  /**
   * M0-RF6: el barrido mira UNA vez, pasado el plazo, si la venta del aprobado
   * quedó hecha. Si no, el cobro entra a la bandeja y se avisa.
   *
   * También lo llama la venta que se completa sola, apenas una regla del
   * negocio le impide emitir: ahí sí se sabe por qué, y el `motivo` viaja a la
   * bandeja y al aviso. El barrido no lo sabe y deja el de por defecto.
   */
  revisarVenta(ventaCompleta: boolean, ahora: Date, motivo?: string): void {
    if (!this.props.estado.equals(EstadoIntentoPos.APROBADO) || this.props.ventaId === null) {
      throw new TransicionIntentoPosInvalidaException(this.props.estado.codigo, 'revisar su venta');
    }
    if (this.props.ventaRevisadaEn !== null) {
      return;
    }
    this.props.ventaRevisadaEn = ahora;
    if (ventaCompleta) {
      return;
    }
    this.props.sinVentaDesde = ahora;
    this.props.motivoSinVenta = (motivo ?? MOTIVO_SIN_VENTA_POR_DEFECTO).slice(0, 300);
    this.record(
      new PagoPosSinVentaEvent(
        this.id.toString(),
        this.props.ventaId.toString(),
        this.props.terminalId.toString(),
        this.props.sucursalId?.toString() ?? null,
        this.props.monto.pesos,
        this.props.resueltoEn ?? ahora,
        ahora,
        this.props.motivoSinVenta,
      ),
    );
  }

  /** Lo llama el repositorio después de guardar: la fila quedó en la versión siguiente. */
  confirmarGuardado(): void {
    this.props.version += 1;
  }

  private guardarReferencia(referencia: string | null): void {
    if (referencia !== null && referencia !== '' && this.props.referenciaProveedor === null) {
      this.props.referenciaProveedor = referencia;
    }
  }

  private datosDelPago(): DatosDelPagoPos {
    return {
      intentoId: this.id.toString(),
      ventaId: this.props.ventaId?.toString() ?? null,
      terminalId: this.props.terminalId.toString(),
      sucursalId: this.props.sucursalId?.toString() ?? null,
      usuarioId: this.props.usuarioId?.toString() ?? null,
      monto: this.props.monto.pesos,
      ...(this.props.tarjeta !== null ? { tarjeta: this.props.tarjeta } : {}),
      ...(this.props.autorizacion !== null ? { autorizacion: this.props.autorizacion } : {}),
      ...(this.props.referenciaProveedor !== null ? { referenciaProveedor: this.props.referenciaProveedor } : {}),
    };
  }

  private exigirVivo(hacia: string): void {
    if (!this.props.estado.estaVivo()) {
      throw new TransicionIntentoPosInvalidaException(this.props.estado.codigo, hacia);
    }
  }

  get terminalId(): UniqueEntityId {
    return this.props.terminalId;
  }

  get ventaId(): UniqueEntityId | null {
    return this.props.ventaId;
  }

  get monto(): Money {
    return this.props.monto;
  }

  get medioPago(): MedioPagoPos | null {
    return this.props.medioPago;
  }

  get descripcion(): string | null {
    return this.props.descripcion;
  }

  get estado(): EstadoIntentoPos {
    return this.props.estado;
  }

  get referenciaProveedor(): string | null {
    return this.props.referenciaProveedor;
  }

  get motivoRechazo(): string | null {
    return this.props.motivoRechazo;
  }

  get sucursalId(): UniqueEntityId | null {
    return this.props.sucursalId;
  }

  get cajaId(): UniqueEntityId | null {
    return this.props.cajaId;
  }

  get usuarioId(): UniqueEntityId | null {
    return this.props.usuarioId;
  }

  get tarjeta(): TarjetaDelCobro | null {
    return this.props.tarjeta;
  }

  get autorizacion(): string | null {
    return this.props.autorizacion;
  }

  get respuestaProveedor(): Record<string, unknown> | null {
    return this.props.respuestaProveedor;
  }

  get creado(): Date {
    return this.props.creado;
  }

  get vence(): Date {
    return this.props.vence;
  }

  get consultadoEn(): Date | null {
    return this.props.consultadoEn;
  }

  get resueltoEn(): Date | null {
    return this.props.resueltoEn;
  }

  get ventaRevisadaEn(): Date | null {
    return this.props.ventaRevisadaEn;
  }

  get sinVentaDesde(): Date | null {
    return this.props.sinVentaDesde;
  }

  get motivoSinVenta(): string | null {
    return this.props.motivoSinVenta;
  }

  get version(): number {
    return this.props.version;
  }
}
