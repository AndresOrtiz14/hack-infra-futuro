import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { ErrorDeVentas } from '../../ventas.exceptions';

export class EncargoInvalidoException extends ErrorDeVentas {
  readonly code = 'ENCARGO_INVALIDO';

  constructor(motivo: string) {
    super(`El encargo no se puede guardar: ${motivo}.`);
  }
}

export class TransicionDeEncargoInvalidaException extends ErrorDeVentas {
  readonly code = 'TRANSICION_DE_ENCARGO_INVALIDA';

  constructor(desde: string, hacia: string) {
    super(`Un encargo ${desde} no puede pasar a ${hacia}.`);
  }
}

export const ESTADOS_ENCARGO = ['pendiente', 'listo', 'retirado', 'anulado'] as const;
export type EstadoEncargo = (typeof ESTADOS_ENCARGO)[number];

export interface ItemDeEncargo {
  productoId: UniqueEntityId | null;
  descripcion: string;
  cantidad: number;
  /** Precio final por unidad, IVA incluido: el que se le dijo al cliente. */
  precioUnitario: Money;
}

export interface EncargoProps {
  clienteId: UniqueEntityId;
  /** El día que lo pasa a buscar. */
  fechaRetiro: Date;
  items: ItemDeEncargo[];
  /** Lo que dejó adelantado. Puede ser cero: hay clientes de confianza. */
  senia: Money;
  estado: EstadoEncargo;
  notas: string | null;
  /** La venta que salió al retirarlo. */
  documentoId: UniqueEntityId | null;
  /**
   * Las claves de los abonos que se sumaron DESPUÉS de tomarlo ("vuelvo el
   * jueves con otros diez mil"). Solo las claves: el monto ya está sumado en
   * `senia`. Sirven para que el reintento de un abono por señal cortada no lo
   * sume dos veces.
   */
  clavesDeAbono?: string[];
  /**
   * CON QUÉ ENTRÓ CADA PESO DEL ABONO (23-10-2026): `{ efectivo: 10000,
   * debito: 5000 }`, sumando el que dejó al encargar y los de después. Al
   * retirar, la parte ya pagada se cobra contra la venta con SU medio y no con
   * el del retiro: si no, los informes decían que el abono en efectivo había
   * entrado con débito. Lo que no está acá (los encargos de antes de esto, o
   * un abono que no pasó por la caja) se toma como del medio del retiro, que
   * es lo que se hacía.
   */
  abonoPorMedio?: Record<string, number>;
  /**
   * EL LOCAL DONDE SE TOMÓ (24-10-2026). Lo fija la base al guardarlo por
   * primera vez y acá solo se lee: el abono entró a la caja de ese local, así
   * que de ahí sale si se devuelve. Vacío en el encargo recién tomado.
   */
  sucursalId?: string | null;
  /**
   * CUÁNDO EMPEZÓ LA ENTREGA QUE TODAVÍA NO TERMINA (24-10-2026). Entregar
   * emite la venta y cobra el saldo, y eso toma unos segundos: un abono que
   * llegaba en ese rato entraba a la caja y el guardado de la entrega lo
   * pisaba. Mientras dure, el abono y la anulación esperan. Pasados dos
   * minutos se da por cortada (un proceso que se cayó no lo traba para
   * siempre).
   */
  entregandoDesde?: Date | null;
  /**
   * QUÉ SE HIZO CON EL ABONO AL ANULARLO (24-10-2026). Con esto el reintento
   * de la misma anulación contesta lo mismo, y otra decisión sobre uno ya
   * anulado se rechaza: antes se podía anular "me quedo con el abono" y
   * después "devolver", y la plata salía de la caja sin bitácora.
   */
  abonoAlAnular?: DestinoDelAbono | null;
  /**
   * EL INTENTO DEL RETIRO QUE VALE (hallazgo H3 del 03-12-2026). La venta del
   * retiro va con la clave `encargo:<id>` para que el reintento no saque dos
   * boletas. Pero si un intento dejó un borrador que ya no sirve (era factura y
   * ahora es boleta, o el encargo se corrigió), ese borrador se descarta y el
   * retiro sigue con `encargo:<id>:<n>`. `null` en los de antes: el primero.
   */
  intentoDelRetiro?: number | null;
}

/** Qué se hizo con el abono al anular: lo devolvió, se lo quedó, o una pantalla de antes que no preguntó. */
export type DestinoDelAbono = 'devuelto' | 'retenido' | 'sin_decir';

export class EncargoYaAnuladoException extends ErrorDeVentas {
  readonly code = 'ENCARGO_YA_ANULADO';

  constructor() {
    super('Ese encargo ya está anulado, y lo que se hizo con el abono quedó anotado. Si hay que mover plata, hazlo desde Caja.');
  }
}

/** Lo que dura como mucho una entrega antes de darla por cortada. */
export const ENTREGA_EN_CURSO_MS = 2 * 60_000;

export class EncargoEnEntregaException extends ErrorDeVentas {
  readonly code = 'ENCARGO_EN_ENTREGA';

  constructor() {
    super('Ese encargo lo están entregando en este momento. Espera a que termine y vuelve a intentarlo.');
  }
}

/**
 * "UNA TORTA PARA EL SÁBADO, TE DEJO LA SEÑA".
 *
 * Es el margen de la panadería y no existía. Sin esto, el encargo vive en un
 * cuaderno al lado de la caja: se pierde el pedido, se olvida la fecha, y la
 * seña —que es plata real que entró— no aparece en ningún arqueo, así que el
 * cierre del día nunca cuadra los sábados.
 *
 * NO ES UNA VENTA TODAVÍA. La venta nace cuando el cliente retira, que es
 * cuando la mercadería sale de verdad; emitir el documento al tomar el encargo
 * declararía al SII una venta que puede no ocurrir nunca.
 *
 * LA SEÑA SÍ ES PLATA QUE ENTRÓ, y por eso va a la caja el día que se deja. Al
 * retirar se cobra el total y se descuenta la seña que ya estaba adentro: así
 * el arqueo de los dos días es correcto y la venta queda pagada entera.
 */
export class Encargo extends AggregateRoot<EncargoProps> {
  private constructor(props: EncargoProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static tomar(datos: {
    clienteId: string;
    fechaRetiro: Date;
    items: ItemDeEncargo[];
    senia?: number;
    notas?: string | null;
    /** Con qué se pagó el abono al encargar, si entró a la caja. */
    medioDelAbono?: string | null;
  }, id?: UniqueEntityId): Encargo {
    if (datos.items.length === 0) {
      throw new EncargoInvalidoException('necesita al menos una cosa encargada');
    }
    if (datos.items.some((i) => i.cantidad <= 0)) {
      throw new EncargoInvalidoException('una cantidad en cero no es un encargo');
    }
    const senia = Money.desdePesos(Math.max(0, Math.round(datos.senia ?? 0)));
    const encargo = new Encargo({
      clienteId: UniqueEntityId.desde(datos.clienteId),
      fechaRetiro: datos.fechaRetiro,
      items: datos.items,
      senia,
      estado: 'pendiente',
      notas: (datos.notas ?? '').trim() === '' ? null : (datos.notas as string).trim(),
      documentoId: null,
      clavesDeAbono: [],
      abonoPorMedio: datos.medioDelAbono && senia.pesos > 0 ? { [datos.medioDelAbono]: senia.pesos } : {},
    }, id);
    if (senia.pesos > encargo.total.pesos) {
      throw new EncargoInvalidoException('el abono no puede ser mayor que lo que vale el encargo');
    }
    return encargo;
  }

  static desdePersistencia(props: EncargoProps, id: UniqueEntityId): Encargo {
    return new Encargo(props, id);
  }

  get clienteId(): UniqueEntityId {
    return this.props.clienteId;
  }

  get fechaRetiro(): Date {
    return this.props.fechaRetiro;
  }

  get items(): ReadonlyArray<ItemDeEncargo> {
    return this.props.items;
  }

  get senia(): Money {
    return this.props.senia;
  }

  get estado(): EstadoEncargo {
    return this.props.estado;
  }

  get notas(): string | null {
    return this.props.notas;
  }

  get documentoId(): UniqueEntityId | null {
    return this.props.documentoId;
  }

  /** Lo que vale el encargo completo. */
  get total(): Money {
    return Money.desdePesos(
      this.props.items.reduce(
        (suma, i) => suma + Math.round(i.precioUnitario.pesos * i.cantidad),
        0,
      ),
    );
  }

  /** Lo que le falta pagar al retirar. */
  get saldo(): Money {
    return Money.desdePesos(Math.max(0, this.total.pesos - this.props.senia.pesos));
  }

  /** Ya se lo llevó: el reintento del retiro no tiene nada más que hacer. */
  get retirado(): boolean {
    return this.props.estado === 'retirado';
  }

  get clavesDeAbono(): ReadonlyArray<string> {
    return this.props.clavesDeAbono ?? [];
  }

  /** Cuándo empezó la entrega que todavía no termina (ver `EncargoProps.entregandoDesde`). */
  get entregandoDesde(): Date | null {
    return this.props.entregandoDesde ?? null;
  }

  private comprobarQueNoLoEstanEntregando(ahora: Date): void {
    const desde = this.props.entregandoDesde;
    if (desde != null && ahora.getTime() - desde.getTime() < ENTREGA_EN_CURSO_MS) {
      throw new EncargoEnEntregaException();
    }
  }

  /** Qué se hizo con el abono al anular (ver `EncargoProps.abonoAlAnular`). */
  get abonoAlAnular(): DestinoDelAbono | null {
    return this.props.abonoAlAnular ?? null;
  }

  /** El local donde se tomó (ver `EncargoProps.sucursalId`). */
  get sucursalId(): string | null {
    return this.props.sucursalId ?? null;
  }

  /** Lo que se sabe de con qué entró el abono (ver `EncargoProps.abonoPorMedio`). */
  get abonoPorMedio(): Readonly<Record<string, number>> {
    return this.props.abonoPorMedio ?? {};
  }

  /**
   * La clave de la venta que sale al retirarlo: la misma en cada intento, así
   * el reintento no saca dos boletas por la misma torta, y con ella se busca
   * la venta de un retiro que quedó a medias.
   */
  get claveDelRetiro(): string {
    const n = this.props.intentoDelRetiro ?? null;
    return n === null ? `encargo:${this.id.toString()}` : `encargo:${this.id.toString()}:${n}`;
  }

  /** El intento del retiro que vale (ver `EncargoProps.intentoDelRetiro`). */
  get intentoDelRetiro(): number | null {
    return this.props.intentoDelRetiro ?? null;
  }

  /**
   * La venta de la clave de ahora no sirve (un borrador de otro tipo o de lo
   * que se encargó antes de corregirlo): el retiro sigue con la clave del
   * intento siguiente. Devuelve ese número.
   */
  otroIntentoDelRetiro(): number {
    this.props.intentoDelRetiro = (this.props.intentoDelRetiro ?? 0) + 1;
    return this.props.intentoDelRetiro;
  }

  /**
   * "VUELVO EL JUEVES CON OTROS DIEZ MIL". Suma un abono a lo que ya dejó.
   *
   * Devuelve `false` si ese abono (su clave) ya estaba sumado: es el reintento
   * del mismo, y no se suma de nuevo. Lanza si el encargo ya no está abierto o
   * si con el abono se pagaría más de lo que vale.
   */
  abonar(monto: number, clave: string, medio?: string | null, ahora = new Date()): boolean {
    if (this.clavesDeAbono.includes(clave)) return false;
    if (this.props.estado !== 'pendiente' && this.props.estado !== 'listo') {
      throw new TransicionDeEncargoInvalidaException(this.props.estado, 'abonado');
    }
    this.comprobarQueNoLoEstanEntregando(ahora);
    const pesos = Math.round(monto);
    if (pesos <= 0) {
      throw new EncargoInvalidoException('el abono tiene que ser más que cero');
    }
    if (pesos > this.saldo.pesos) {
      throw new EncargoInvalidoException(
        `con ese abono pagaría más de lo que vale: le faltan ${this.saldo.toString()}`,
      );
    }
    this.props.senia = Money.desdePesos(this.props.senia.pesos + pesos);
    this.props.clavesDeAbono = [...this.clavesDeAbono, clave];
    if (medio) {
      this.props.abonoPorMedio = { ...this.abonoPorMedio, [medio]: (this.abonoPorMedio[medio] ?? 0) + pesos };
    }
    return true;
  }

  /**
   * El abono de esa clave no alcanzó a entrar a la caja (28-11-2026): se saca
   * de lo sumado. Sin esto el encargo decía que faltaba menos de lo que de
   * verdad había pagado, y la cajera, al reintentar con otro medio, lo sumaba
   * de nuevo. Si la clave no está, no hay nada que sacar.
   */
  deshacerAbono(monto: number, clave: string, medio?: string | null): void {
    if (!this.clavesDeAbono.includes(clave)) return;
    const pesos = Math.round(monto);
    this.props.senia = Money.desdePesos(Math.max(0, this.props.senia.pesos - pesos));
    this.props.clavesDeAbono = this.clavesDeAbono.filter((c) => c !== clave);
    if (medio && this.abonoPorMedio[medio] !== undefined) {
      this.props.abonoPorMedio = { ...this.abonoPorMedio, [medio]: Math.max(0, this.abonoPorMedio[medio] - pesos) };
    }
  }

  /**
   * "ERAN DOS TORTAS, NO UNA" (29-11-2026). Corrige lo encargado, el día del
   * retiro o la nota mientras no se haya entregado ni anulado. Antes había que
   * anular y escribirlo todo de nuevo.
   *
   * El abono que ya dejó NO se toca: es plata que entró a la caja. Por eso el
   * encargo corregido no puede valer menos que lo que ya pagó.
   */
  corregir(
    datos: { items?: ItemDeEncargo[]; fechaRetiro?: Date; notas?: string | null },
    ahora = new Date(),
  ): void {
    if (this.props.estado !== 'pendiente' && this.props.estado !== 'listo') {
      throw new TransicionDeEncargoInvalidaException(this.props.estado, 'corregido');
    }
    this.comprobarQueNoLoEstanEntregando(ahora);
    if (datos.items !== undefined) {
      if (datos.items.length === 0) {
        throw new EncargoInvalidoException('necesita al menos una cosa encargada');
      }
      if (datos.items.some((i) => i.cantidad <= 0)) {
        throw new EncargoInvalidoException('una cantidad en cero no es un encargo');
      }
      const total = datos.items.reduce((suma, i) => suma + Math.round(i.precioUnitario.pesos * i.cantidad), 0);
      if (this.props.senia.pesos > total) {
        throw new EncargoInvalidoException(
          `ya dejó ${this.props.senia.toString()} de abono, y corregido vale ${Money.desdePesos(total).toString()}`,
        );
      }
      this.props.items = datos.items;
    }
    if (datos.fechaRetiro !== undefined) this.props.fechaRetiro = datos.fechaRetiro;
    if (datos.notas !== undefined) {
      this.props.notas = (datos.notas ?? '').trim() === '' ? null : (datos.notas as string).trim();
    }
  }

  /**
   * Lanza si ya no se puede entregar. Va ANTES de emitir: un encargo anulado
   * no puede llegar a sacar una boleta para después recién chocar.
   */
  comprobarQueSePuedeRetirar(): void {
    if (this.props.estado !== 'pendiente' && this.props.estado !== 'listo') {
      throw new TransicionDeEncargoInvalidaException(this.props.estado, 'retirado');
    }
  }

  /** Está hecho y esperando en el mostrador. */
  marcarListo(): void {
    if (this.props.estado !== 'pendiente') {
      throw new TransicionDeEncargoInvalidaException(this.props.estado, 'listo');
    }
    this.props.estado = 'listo';
  }

  /**
   * Se lo llevó, y quedó atado a la venta que lo respalda.
   *
   * Se puede retirar sin haber pasado por "listo": la panadería chica lo tiene
   * hecho y el cliente llega, y obligar a marcarlo antes sería un paso de más
   * que nadie va a dar con la cola esperando.
   */
  retirar(documentoId: string): void {
    this.comprobarQueSePuedeRetirar();
    this.props.estado = 'retirado';
    this.props.documentoId = UniqueEntityId.desde(documentoId);
    this.props.entregandoDesde = null;
  }

  /** Empieza a entregarlo: desde acá y hasta que termine, el abono y la anulación esperan. */
  empezarEntrega(ahora = new Date()): void {
    this.comprobarQueSePuedeRetirar();
    this.props.entregandoDesde = ahora;
  }

  /** La entrega no terminó (falló el cobro, se cortó): queda como estaba. */
  soltarEntrega(): void {
    this.props.entregandoDesde = null;
  }

  /**
   * No lo vino a buscar, o lo canceló.
   *
   * NO devuelve la seña sola: qué se hace con esa plata lo decide el
   * comerciante —hay quien la devuelve y quien la retiene por el trabajo ya
   * hecho—, y adivinarlo sería mover plata de un cliente por nuestra cuenta.
   */
  anular(destino: DestinoDelAbono = 'sin_decir', ahora = new Date()): boolean {
    if (this.props.estado === 'retirado') {
      throw new TransicionDeEncargoInvalidaException('retirado', 'anulado');
    }
    if (this.props.estado === 'anulado') {
      // El reintento de lo mismo (se perdió la respuesta): no cambia nada.
      if (this.props.abonoAlAnular === destino) return false;
      throw new EncargoYaAnuladoException();
    }
    this.comprobarQueNoLoEstanEntregando(ahora);
    this.props.abonoAlAnular = destino;
    this.props.estado = 'anulado';
    return true;
  }

  /**
   * Vuelve a como estaba si la devolución del abono no pudo salir de la caja
   * (24-10-2026): un encargo anulado con la plata todavía adentro desaparecía
   * de la lista y nadie la sacaba nunca.
   */
  deshacerAnulacion(estadoAnterior: EstadoEncargo): void {
    if (this.props.estado !== 'anulado' || estadoAnterior === 'anulado' || estadoAnterior === 'retirado') return;
    this.props.estado = estadoAnterior;
    this.props.abonoAlAnular = null;
  }
}
