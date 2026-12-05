import { EventPublisher } from '@shared/application/event-publisher';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ComprobanteVenta } from '../../domain/entities/comprobante-venta.entity';
import { VentaDeLaCajaBajoLaListaEvent } from '../../domain/events/venta-de-la-caja-bajo-la-lista.event';
import { VentaSinBoletaDeLaCajaEvent } from '../../domain/events/venta-sin-boleta-de-la-caja.event';
import { ComprobanteVentaRepository } from '../../domain/repositories/comprobante-venta.repository';
import { TotalesComprobante } from '../../domain/value-objects/totales-comprobante.vo';
import {
  ComprobanteNoEncontradoException,
  PagosNoCuadranConLaVentaException,
  SinConsumidorFinalException,
  VentaDeLaCajaInvalidaException,
  VentaDeLaCajaMuyAntiguaException,
} from '../../ventas.exceptions';
import { CrearComprobanteBorradorUseCase } from '../comprobante/crear-comprobante-borrador.use-case';
import { EmitirComprobanteUseCase } from '../comprobante/emitir-comprobante.use-case';
import { LineaVentaInput, lineaVentaDesde } from '../linea-venta.input';
import { AutorizacionesDeInternoPort, EmisionConElSiiPort } from '../mostrador/comprobante-interno';
import { RevisarTopeDeDescuento, VIGENCIA_DE_LA_AUTORIZACION_MS } from '../mostrador/tope-de-descuento';
import { CajaDeLaVentaPort } from '../ports/caja-de-la-venta.port';
import { ConsumidorFinalPort } from '../ports/consumidor-final.port';
import { FolioDeLaCajaPort } from '../ports/folio-de-la-caja.port';

/** Pasado esto, la venta no sube sola: su turno ya se arqueó y se cerró. */
export const DIAS_MAXIMOS_VENTA_DE_LA_CAJA = 30;

const MS_POR_DIA = 24 * 60 * 60 * 1000;

/**
 * Hasta cuánto antes de la venta se buscan precios de lista más bajos para el
 * aviso de la boleta impresa (hallazgo R3.1 del ciclo fiscal, 02-12-2026). La
 * caja pudo bajar la lista horas antes de vender, y el servidor no sabe
 * cuándo: no anota cuándo cada caja bajó los productos. Un día cubre una
 * jornada sin internet.
 */
export const VENTANA_DE_LA_LISTA_DE_LA_CAJA_MS = MS_POR_DIA;

export interface PagoDeLaCaja {
  medioPago: string;
  /** Lo que se imputa a la venta, en pesos: el total EXACTO, sin el redondeo del efectivo. */
  monto: number;
  /** Sin cuenta, la del medio en el local. */
  cuentaDestinoId?: string;
}

export interface RegistrarVentaDeLaCajaInput {
  /** La pone la caja UNA vez por venta y la repite en cada reintento. */
  claveIdempotencia: string;
  /** El reloj de la caja cuando se hizo la venta. */
  hechaEn: Date;
  /** El reloj de la caja cuando mandó ESTE intento (se vuelve a poner en cada reintento). */
  enviadaEn: Date;
  tipoDocumento: string;
  /** Sin cliente, la venta queda a nombre del Consumidor Final del negocio. */
  clienteId?: string;
  lineas: LineaVentaInput[];
  autorizacionDescuentoId?: string | null;
  /**
   * La autorización de un administrador para vender sin boleta
   * (`POST /mostrador/autorizar-interno`), si la caja la pidió con internet.
   */
  autorizacionInternoId?: string | null;
  /** Vacío es fiado: la venta sale a crédito y no entra plata. */
  pagos: PagoDeLaCaja[];
  /** Las monedas que el redondeo a $10 le sacó (negativo) o le sumó (positivo) al cajón. */
  redondeoEfectivo?: number;
  /**
   * El folio que la caja ya imprimió en la boleta, de los que se apartó para
   * vender sin internet. Solo en boletas, y siempre junto con `dispositivoId`.
   */
  folio?: number;
  /**
   * La caja instalada que imprimió la boleta: el folio tiene que ser de ella.
   * En un comprobante interno puede venir sola, para decir de qué caja es.
   */
  dispositivoId?: string;
}

export interface RegistrarVentaDeLaCajaOutput {
  ventaId: string;
  correlativo: number;
  /** `true` si esto fue un reintento de una venta que ya había llegado. */
  yaExistia: boolean;
}

/**
 * LA VENTA DE LA CAJA INSTALADA, ENTERA Y EN UNA SOLA LLAMADA (30-10-2026).
 *
 * La caja instalada es un programa en el computador del local que vende con y
 * sin internet y sube las ventas después. En el mostrador web vender son tres
 * o cuatro llamadas (borrador, emitir, cobro, redondeo) y cada una pone la
 * hora del servidor: una venta hecha sin internet que sube dos horas después
 * caía en el turno de caja equivocado, y si la conexión se cortaba entre
 * llamadas quedaba una boleta emitida con la plata sin entrar.
 *
 * Acá entra todo junto y con LA HORA EN QUE DE VERDAD SE HIZO, sin creerle el
 * reloj a la caja: `hechaEn + (ahora - enviadaEn)`. La caja manda las dos
 * horas de SU reloj, así que la diferencia entre ellas es cuánto tiempo pasó
 * de verdad, y la cuenta corrige sola un reloj atrasado o adelantado. Una
 * venta en línea con el reloj de la caja corrido diez minutos queda a la hora
 * del servidor; una de hace dos horas queda hace dos horas.
 *
 * Usa los MISMOS casos de uso que el mostrador (el borrador con su tope de
 * descuento y sus promociones, emitir con su correlativo bajo candado, el
 * cobro con su clave), así que nada de esto toca el XML, la firma, los folios
 * ni el diálogo con el SII: eso sigue pasando al publicarse
 * `comprobante.emitido`, como siempre.
 *
 * TODO ES IDEMPOTENTE, paso por paso: el borrador por la clave, emitir porque
 * relee bajo candado, cada cobro por `${clave}:cobro:${n}` y el redondeo por
 * `redondeo:${ventaId}`. La caja puede repetir la llamada entera las veces que
 * quiera (se cortó la red, no supo si llegó) y el resultado es el mismo.
 */
export class RegistrarVentaDeLaCajaUseCase {
  constructor(
    private readonly comprobantes: ComprobanteVentaRepository,
    private readonly crearBorrador: CrearComprobanteBorradorUseCase,
    private readonly emitir: EmitirComprobanteUseCase,
    private readonly caja: CajaDeLaVentaPort,
    private readonly consumidorFinal: ConsumidorFinalPort,
    private readonly reloj: () => Date = () => new Date(),
    /**
     * Los folios apartados por la caja (30-10-2026). Opcional para no romper a
     * quien arma el caso de uso sin él: sin puerto, una venta que trae folio
     * se rechaza en vez de emitirse con otro número.
     */
    private readonly folioDeLaCaja?: FolioDeLaCajaPort,
    /** Para avisar la venta que quedó con el total de la caja. Sin él, el aviso sale igual por el buzón. */
    private readonly publisher?: EventPublisher,
    /**
     * Para avisar de la boleta ya impresa cobrada bajo la lista más allá del
     * tope (hallazgo R2.4 del ciclo fiscal). Opcional: sin él no se avisa.
     */
    private readonly tope?: RevisarTopeDeDescuento,
    /**
     * Para anotar y avisar la venta sin boleta en un negocio que emite
     * (hallazgo H4 del 03-12-2026). Opcional: sin él no se anota.
     */
    private readonly interno?: { emision: EmisionConElSiiPort; autorizaciones: AutorizacionesDeInternoPort },
  ) {}

  async execute(input: RegistrarVentaDeLaCajaInput): Promise<RegistrarVentaDeLaCajaOutput> {
    const clave = input.claveIdempotencia.trim();
    if (clave === '') {
      throw new VentaDeLaCajaInvalidaException(
        'La venta llegó sin su clave. La caja tiene que mandarla siempre.',
      );
    }
    const horaReal = horaRealDeLaVenta(input.hechaEn, input.enviadaEn, this.reloj());
    this.revisarPagos(input);
    this.revisarFolio(input);

    const clienteId = input.clienteId ?? (await this.consumidorFinal.idDelNegocio());
    if (clienteId === null || clienteId === '') {
      throw new SinConsumidorFinalException();
    }

    // SIN PAGOS ES FIADO, salvo que no haya nada que cobrar (hallazgo L de la
    // revisión del 30-11): la venta de $0 entra al contado y sin cobro. Como
    // fiado, al Consumidor final se le rechazaba, y el borrador ya guardado a
    // crédito hacía que cada reintento chocara igual, para siempre.
    const fiado = input.pagos.length === 0 && totalDeLasLineas(input.lineas) > 0;
    const { id: ventaId, yaExistia } = await this.crearBorrador.execute({
      tipoDocumento: input.tipoDocumento,
      clienteId,
      fecha: horaReal,
      // Fiado es una venta a crédito también para el SII: el documento sale
      // igual, lo que no ocurre es el pago.
      formaPago: fiado ? 'credito' : 'contado',
      lineas: input.lineas,
      claveIdempotencia: clave,
      autorizacionDescuentoId: input.autorizacionDescuentoId ?? null,
      // Igual que el mostrador: el precio que llega de afuera se compara con el
      // catálogo para el tope del descuento. Salvo la boleta que ya salió
      // impresa con su folio (hallazgo R1.3 del ciclo fiscal, 02-12-2026): se
      // cobró con la lista de ese momento, y si el dueño subió los precios
      // mientras la caja estaba sin internet, compararla con la lista nueva la
      // hacía pasar por un descuento y la rechazaba para siempre. El descuento
      // escrito a mano se sigue revisando.
      compararConLaLista: input.folio === undefined,
      // LAS PROMOS DE CUANDO SE VENDIÓ, no las de cuando subió (12-11-2026):
      // la boleta ya salió con esa promo y la plata ya está en el cajón.
      promocionesVigentesEl: horaReal,
    });

    const venta = await this.comprobantes.buscarPorId(UniqueEntityId.desde(ventaId));
    if (venta === null) {
      throw new ComprobanteNoEncontradoException(ventaId);
    }
    // En el reintento manda la hora con que quedó la venta la primera vez, no
    // la recalculada: si la primera llamada alcanzó a crear el borrador y se
    // cortó antes de emitir, la boleta y los cobros tienen que quedar a la
    // misma hora que él.
    const hora = yaExistia ? venta.fecha : horaReal;

    // LOS PAGOS TIENEN QUE DAR EL TOTAL, y se mira ANTES de emitir: un
    // documento rechazado no puede consumir un número de la secuencia. El total
    // es el del dominio, con las promociones que el servidor le aplicó al
    // borrador, que es lo que dice la boleta.
    const total = venta.totales().total.pesos;
    const sumaPagos = input.pagos.reduce((suma, pago) => suma + pago.monto, 0);
    if (!fiado && sumaPagos !== total) {
      await this.conElTotalCobrado(venta, input.lineas, sumaPagos, total);
    }
    // Y que cada medio tenga a dónde ir, también antes de emitir.
    const medios = input.pagos.filter((p) => !conCuenta(p)).map((p) => p.medioPago);
    await this.caja.comprobarCuentas(medios, input.redondeoEfectivo !== undefined);

    // EL FOLIO QUE LA CAJA YA IMPRIMIÓ, anotado antes de emitir: un folio que
    // no es de esta caja, o que ya usó otra venta, rechaza la venta sin gastar
    // un número de la secuencia. Fiscal lo encuentra anotado al armar el
    // documento y lo usa en vez de pedir uno.
    if (input.folio !== undefined && input.dispositivoId !== undefined) {
      if (this.folioDeLaCaja === undefined) {
        throw new VentaDeLaCajaInvalidaException(
          'Este servidor no recibe boletas con folio de la caja. Súbela sin folio o avísale al soporte.',
        );
      }
      await this.folioDeLaCaja.anotar({
        ventaId,
        dispositivoId: input.dispositivoId,
        afecta: venta.lineas.some((linea) => !linea.esExento()),
        folio: input.folio,
      });
    }

    // LA BOLETA YA IMPRESA NO SE VUELVE A JUZGAR (01-12-2026): con su folio
    // en manos del cliente, rechazarla por el mínimo, lo apagado o el tope de
    // fiado la dejaba en borrador con el folio pegado, sin llegar nunca al SII.
    const { correlativo } = await this.emitir.execute({
      documentoId: ventaId,
      fechaEmision: hora,
      yaImpresa: input.folio !== undefined,
    });

    for (const [indice, pago] of input.pagos.entries()) {
      await this.caja.registrarCobro({
        ventaId,
        clienteId: venta.clienteId.toString(),
        monto: pago.monto,
        medioPago: pago.medioPago,
        cuentaDestinoId: conCuenta(pago) ? pago.cuentaDestinoId : undefined,
        // La misma forma que el mostrador cuando se paga con dos medios.
        claveIdempotencia: `${clave}:cobro:${indice + 1}`,
        pagadoEn: hora,
      });
    }

    // EL REDONDEO DEL EFECTIVO, aparte del cobro: el cobro imputa el total
    // exacto que dice el documento, y la diferencia de monedas entra como
    // movimiento propio de la caja, igual que en el mostrador.
    if (input.redondeoEfectivo !== undefined) {
      await this.caja.anotarRedondeo({
        delta: input.redondeoEfectivo,
        concepto: `Redondeo en efectivo (${nombreDelDocumento(input.tipoDocumento)} ${correlativo})`,
        referenciaId: `redondeo:${ventaId}`,
        fecha: hora,
      });
    }

    // Al final, con la plata ya adentro: el aviso no puede dejar la venta a medias.
    await this.avisarSiQuedoBajoLaLista(input, clienteId, ventaId, correlativo, hora);
    await this.anotarSiFueSinBoleta(input, ventaId, correlativo, total, hora);

    return { ventaId, correlativo, yaExistia: yaExistia === true };
  }

  /**
   * LA VENTA YA COBRADA QUEDA CON LO QUE COBRÓ LA CAJA (28-11-2026).
   *
   * Las promos de la caja son una copia de cuando bajó la lista. Si al subir
   * la venta la promo ya venció o el dueño la apagó, el total del servidor no
   * cuadra con lo cobrado, y como el borrador ya quedó guardado, cada
   * reintento fallaba igual: la boleta estaba en manos del cliente, el dinero
   * en el cajón, y la única salida era descartarla.
   *
   * Si lo cobrado se explica con las promos que el negocio tiene cargadas, la
   * venta queda con ese total y marcada para que el dueño la revise (a la
   * bitácora y a sus avisos, por el buzón). Si no se explica, se rechaza como
   * siempre: no es una promo vieja, es un descuento sin clave.
   */
  private async conElTotalCobrado(
    venta: ComprobanteVenta,
    lineas: LineaVentaInput[],
    cobrado: number,
    delServidor: number,
  ): Promise<void> {
    const nuevas = venta.estado.esBorrador() ? await this.crearBorrador.lineasConElTotalCobrado(lineas, cobrado) : null;
    if (nuevas === null || TotalesComprobante.desdeItems(nuevas).total.pesos !== cobrado) {
      throw new PagosNoCuadranConLaVentaException(cobrado, delServidor);
    }
    venta.cobrarConElTotalDeLaCaja(nuevas, delServidor);
    await this.comprobantes.guardar(venta);
    await this.publisher?.publish(venta.pullDomainEvents());
  }

  /**
   * LA BOLETA IMPRESA BAJO LA LISTA SE ACEPTA, PERO SE AVISA (hallazgo R2.4
   * del ciclo fiscal, 02-12-2026). R1.3 dejó de compararla con la lista para
   * no rechazar una boleta que ya está en manos del cliente, y con eso un
   * cajero podía apartar folios y subir a $100 un producto de $10.000 sin
   * tope. No se rechaza (el folio ya salió impreso), pero si algún renglón
   * queda bajo la lista más allá del tope, el administrador recibe un aviso y
   * queda en la bitácora con el cajero, el folio y el descuento.
   *
   * Se compara con el precio de lista MÁS BAJO que rigió desde 24 horas antes
   * de la venta hasta hoy (hallazgo R3.1): la caja vende con la lista que bajó
   * antes, y el precio que el dueño subió mientras estaba sin internet no es
   * un descuento del cajero, aunque el cambio sea anterior a la venta. Los
   * renglones COMO LLEGARON, igual que el tope del borrador: la rebaja de una
   * promoción la pone el sistema.
   */
  private async avisarSiQuedoBajoLaLista(
    input: RegistrarVentaDeLaCajaInput,
    clienteId: string,
    ventaId: string,
    correlativo: number,
    hora: Date,
  ): Promise<void> {
    const { tope, publisher } = this;
    if (tope === undefined || publisher === undefined) return;
    if (input.folio === undefined || input.dispositivoId === undefined) return;
    const hallado = await tope.bajoLaListaSobreElTope(
      input.lineas.map(lineaVentaDesde),
      { clienteId, vigenteDesde: new Date(hora.getTime() - VENTANA_DE_LA_LISTA_DE_LA_CAJA_MS) },
      // La autorización del administrador, gastada por este mismo intento de
      // cobro, como en el borrador (hallazgo R3.2): lo que cubre no se avisa.
      // Vigente desde media hora antes de la venta: la caja la pidió al vender.
      {
        id: input.autorizacionDescuentoId,
        usadaPor: `cobro:${input.claveIdempotencia.trim()}`,
        vigenteDesde: new Date(hora.getTime() - VIGENCIA_DE_LA_AUTORIZACION_MS),
      },
    );
    if (hallado === null) return;
    // Si el aviso falla, la venta igual quedó: no se le devuelve un error a la
    // caja por algo que no cambia la boleta ni la plata.
    await publisher.publish([
      new VentaDeLaCajaBajoLaListaEvent(
        ventaId,
        input.folio,
        correlativo,
        input.dispositivoId,
        hallado.tope,
        hallado.renglones,
        hora,
        hallado.conAutorizacion,
      ),
    ]).catch(() => undefined);
  }

  /**
   * LA VENTA SIN BOLETA DE LA CAJA SE ACEPTA, PERO QUEDA ANOTADA Y AVISA
   * (hallazgo H4 de la revisión del hallazgo D, 03-12-2026). En un negocio que
   * emite con el SII, Vender pide la clave de un administrador para un
   * comprobante interno, y la caja instalada lo subía sin nada: 201 y sin
   * rastro. No se rechaza, porque la caja ya vendió sin internet y la venta no
   * se puede deshacer; pero publica `venta.caja-sin-boleta`, que la bitácora
   * anota con quien la subió, la caja, el monto y la hora de la venta, y que la
   * campana junta en un aviso por caja y por día.
   *
   * Con el SII apagado el interno es el documento de siempre y no se anota. Si
   * trae una autorización de un administrador que sirve, se gasta para este
   * intento de cobro, como en Vender, y no avisa. El reintento de la misma
   * subida da el mismo hecho, con la misma hora, y no se cuenta dos veces. Si
   * el aviso falla, la venta igual queda.
   */
  private async anotarSiFueSinBoleta(
    input: RegistrarVentaDeLaCajaInput,
    ventaId: string,
    correlativo: number,
    total: number,
    hora: Date,
  ): Promise<void> {
    const { interno, publisher } = this;
    if (interno === undefined || publisher === undefined) return;
    if (input.tipoDocumento !== 'ticket') return;
    if (!(await interno.emision.estaEncendida())) return;
    const id = (input.autorizacionInternoId ?? '').trim();
    if (id !== '') {
      // Vigente desde media hora antes de la venta: la caja la pidió al vender.
      const usada = await interno.autorizaciones.usar(
        id,
        `cobro:${input.claveIdempotencia.trim()}`,
        new Date(hora.getTime() - VIGENCIA_DE_LA_AUTORIZACION_MS),
      );
      if (usada !== null) return;
    }
    await publisher
      .publish([new VentaSinBoletaDeLaCajaEvent(ventaId, correlativo, input.dispositivoId ?? null, total, hora)])
      .catch(() => undefined);
  }

  /** El folio de la caja viene completo y solo en boletas. */
  private revisarFolio(input: RegistrarVentaDeLaCajaInput): void {
    const conFolio = input.folio !== undefined;
    const conCaja = input.dispositivoId !== undefined;
    if (!conFolio && !conCaja) return;
    // El comprobante interno puede decir de qué caja es, sin folio (H4).
    if (!conFolio && input.tipoDocumento === 'ticket') return;
    if (conFolio !== conCaja) {
      throw new VentaDeLaCajaInvalidaException(
        'La venta trae el folio sin la caja que lo imprimió, o al revés. La caja tiene que mandar las dos cosas.',
      );
    }
    if (input.tipoDocumento !== 'boleta') {
      throw new VentaDeLaCajaInvalidaException(
        'Solo la boleta lleva un folio apartado por la caja. Esta venta no es boleta: súbela sin folio.',
      );
    }
  }

  /** Lo que se puede saber de los pagos sin mirar la venta. */
  private revisarPagos(input: RegistrarVentaDeLaCajaInput): void {
    for (const pago of input.pagos) {
      if (!Number.isInteger(pago.monto) || pago.monto <= 0) {
        throw new VentaDeLaCajaInvalidaException(
          'Cada pago tiene que ser de un monto entero mayor que cero. Revisa los pagos de esta venta.',
        );
      }
    }
    const redondeo = input.redondeoEfectivo;
    if (redondeo === undefined) return;
    if (!Number.isInteger(redondeo) || redondeo === 0 || Math.abs(redondeo) > 5) {
      throw new VentaDeLaCajaInvalidaException(
        'El redondeo del efectivo tiene que ser de entre -5 y 5 pesos, y no puede ser cero.',
      );
    }
    if (!input.pagos.some((p) => p.medioPago === 'efectivo')) {
      throw new VentaDeLaCajaInvalidaException(
        'Esta venta trae redondeo pero ningún pago en efectivo. El redondeo solo existe cuando se paga en efectivo.',
      );
    }
  }
}

/**
 * La hora real de la venta: la de la caja, corrida por lo que el reloj de la
 * caja está corrido respecto del servidor. Nunca en el futuro: un reloj que
 * salta para atrás entre la venta y el envío daría una hora que todavía no
 * pasó, y esa venta caería en un turno que no existe.
 */
export function horaRealDeLaVenta(hechaEn: Date, enviadaEn: Date, ahora: Date): Date {
  if (!esFecha(hechaEn) || !esFecha(enviadaEn)) {
    throw new VentaDeLaCajaInvalidaException(
      'La venta llegó sin la hora en que se hizo o en que se mandó. La caja tiene que mandar las dos.',
    );
  }
  const corrida = hechaEn.getTime() + (ahora.getTime() - enviadaEn.getTime());
  const hora = new Date(Math.min(corrida, ahora.getTime()));
  if (ahora.getTime() - hora.getTime() > DIAS_MAXIMOS_VENTA_DE_LA_CAJA * MS_POR_DIA) {
    throw new VentaDeLaCajaMuyAntiguaException(DIAS_MAXIMOS_VENTA_DE_LA_CAJA);
  }
  return hora;
}

/** Lo que suman los renglones como llegan de la caja, con sus rebajas. */
function totalDeLasLineas(lineas: LineaVentaInput[]): number {
  return TotalesComprobante.desdeItems(lineas.map(lineaVentaDesde)).total.pesos;
}

function esFecha(valor: Date): boolean {
  return valor instanceof Date && !Number.isNaN(valor.getTime());
}

function conCuenta(pago: PagoDeLaCaja): pago is PagoDeLaCaja & { cuentaDestinoId: string } {
  return pago.cuentaDestinoId !== undefined && pago.cuentaDestinoId !== '';
}

function nombreDelDocumento(tipo: string): string {
  if (tipo === 'factura') return 'Factura';
  if (tipo === 'ticket') return 'Comprobante';
  return 'Boleta';
}
