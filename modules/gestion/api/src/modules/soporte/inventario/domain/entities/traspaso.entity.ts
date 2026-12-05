import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import {
  BloqueGuia,
  DatosDelTraspaso,
  FaltanteDelTraspaso,
  LocalDelTraspaso,
  TraspasoAnulado,
  TraspasoConFaltante,
  TraspasoEnviado,
  TraspasoRecibido,
} from '../events/traspaso.events';
import {
  CantidadMovimientoInvalidaException,
  TraspasoCantidadRecibidaInvalidaException,
  TraspasoDeOtroLocalException,
  TraspasoEnOtroEstadoException,
  TraspasoMismoLocalException,
  TraspasoProductoRepetidoException,
  TraspasoSinLineasException,
} from '../../inventario.exceptions';
import { redondear } from '../conteo-de-inventario';

export type EstadoTraspaso = 'borrador' | 'enviado' | 'recibido' | 'recibido_con_diferencias' | 'anulado';

export interface LineaTraspaso {
  /** 1, 2, 3…: es lo que va en la referencia del kardex y en el papel. */
  numeroLinea: number;
  productoId: string;
  /** El nombre del producto copiado al armar el traspaso: el papel dice lo que se mandó. */
  descripcion: string;
  unidad: string;
  enviada: number;
  /** `null` mientras no se recibe. */
  recibida: number | null;
  /**
   * El costo del producto al ENVIAR, en pesos sin IVA (`null` si no tenía).
   * Se copia para que la guía y el faltante digan cuánta plata iba en el
   * camión ese día, aunque el costo cambie después.
   */
  costoUnitario: number | null;
}

/**
 * Un movimiento de stock que el traspaso pide, CON SU LOCAL. El repositorio
 * lo escribe en ese local (`stock-en-local.store.ts`), nunca en el del request.
 */
export interface MovimientoDelTraspaso {
  sucursalId: string;
  productoId: string;
  numeroLinea: number;
  tipo: 'entrada' | 'salida';
  motivo: 'traspaso_salida' | 'traspaso_entrada' | 'merma';
  cantidad: number;
  referenciaId: string;
  /**
   * Solo el faltante: es una pérdida que YA ocurrió, y si el destino venía en
   * negativo el saldo tiene que mostrarlo en vez de impedir recibir. La salida
   * del origen nunca: no se manda lo que el sistema no tiene.
   */
  permitirNegativo: boolean;
  /** Solo la llegada: si el producto no tiene ficha en el destino, se le abre. */
  abrirSiNoHay: boolean;
}

/** Los dos locales del traspaso, con nombre y dirección (los pone la aplicación). */
export interface LocalesDelTraspaso {
  origen: LocalDelTraspaso;
  destino: LocalDelTraspaso;
}

/** Quién pide la acción y dónde está parado. */
export interface QuienLoHace {
  usuarioId: string | null;
  esAdmin: boolean;
  /** El local donde está parada la sesión, o `null` en "Todos los locales". */
  localActivo: string | null;
}

export type AccionDelTraspaso = 'crear' | 'enviar' | 'recibir' | 'anular';

interface TraspasoProps {
  numero: number;
  origenId: string;
  destinoId: string;
  estado: EstadoTraspaso;
  lineas: LineaTraspaso[];
  nota: string | null;
  creadoPor: string | null;
  creadoEl: Date;
  enviadoPor: string | null;
  enviadoEl: Date | null;
  recibidoPor: string | null;
  recibidoEl: Date | null;
  anuladoPor: string | null;
  anuladoEl: Date | null;
  claveIdempotencia: string | null;
  /** Lo llena el punto 5 cuando la guía salga al SII. Hoy siempre vacío. */
  guiaDteId: string | null;
}

/** El IVA de la guía valorizada. Es el de siempre; la guía no cambia impuestos. */
const TASA_IVA = 0.19;

/**
 * TRASPASO ENTRE LOCALES: mercadería que sale de un local del negocio y entra
 * en otro.
 *
 *     borrador ──enviar──▶ enviado ──recibir──▶ recibido
 *        │                    │                 (o recibido con diferencias)
 *        └──anular──▶ anulado ◀──anular──┘
 *
 * MIENTRAS ESTÁ ENVIADO, LA MERCADERÍA NO ESTÁ EN NINGÚN LOCAL: salió del
 * origen y todavía no entra al destino. Es "en camino entre locales", y el
 * consolidado lo muestra aparte para que el total del negocio no parezca
 * haberse perdido.
 *
 * LO QUE NO LLEGA ES MERMA DEL DESTINO ("faltó en el traspaso"): al recibir
 * entra lo que se mandó y sale como merma la diferencia. Así el historial del
 * destino cuenta las dos cosas, y el reporte de merma suma esa plata.
 *
 * Cada método que mueve stock devuelve los movimientos a escribir (con su
 * local), o `null` si el traspaso YA estaba donde se pedía (el doble toque, o
 * dos personas recibiendo a la vez): no se mueve nada de nuevo y no es error.
 */
export class Traspaso extends AggregateRoot<TraspasoProps> {
  private constructor(props: TraspasoProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(input: {
    numero: number;
    origenId: string;
    destinoId: string;
    lineas: Array<Omit<LineaTraspaso, 'numeroLinea' | 'recibida'>>;
    nota?: string | null;
    creadoPor: string | null;
    ahora: Date;
    claveIdempotencia?: string | null;
    id?: UniqueEntityId;
  }): Traspaso {
    if (input.origenId === input.destinoId) throw new TraspasoMismoLocalException();
    if (input.lineas.length === 0) throw new TraspasoSinLineasException();
    const vistos = new Set<string>();
    for (const linea of input.lineas) {
      if (vistos.has(linea.productoId)) throw new TraspasoProductoRepetidoException(linea.descripcion);
      vistos.add(linea.productoId);
      if (!Number.isFinite(linea.enviada) || linea.enviada <= 0) {
        throw new CantidadMovimientoInvalidaException(linea.enviada);
      }
    }
    const nota = (input.nota ?? '').trim();
    return new Traspaso(
      {
        numero: input.numero,
        origenId: input.origenId,
        destinoId: input.destinoId,
        estado: 'borrador',
        lineas: input.lineas.map((linea, i) => ({
          ...linea,
          enviada: redondear(linea.enviada),
          numeroLinea: i + 1,
          recibida: null,
        })),
        nota: nota === '' ? null : nota.slice(0, 500),
        creadoPor: input.creadoPor,
        creadoEl: input.ahora,
        enviadoPor: null,
        enviadoEl: null,
        recibidoPor: null,
        recibidoEl: null,
        anuladoPor: null,
        anuladoEl: null,
        claveIdempotencia: input.claveIdempotencia ?? null,
        guiaDteId: null,
      },
      input.id,
    );
  }

  static desdePersistencia(props: TraspasoProps, id: UniqueEntityId): Traspaso {
    return new Traspaso({ ...props, lineas: props.lineas.map((l) => ({ ...l })) }, id);
  }

  /**
   * QUIÉN PUEDE QUÉ (decisión del 18-10): envía cualquiera del origen, recibe
   * cualquiera del destino, y el administrador cualquiera de las dos cosas
   * desde donde esté parado. Armar y anular son del origen, como enviar.
   *
   * Se mira el local DE LA SESIÓN, que para quien no es administrador es el
   * suyo (lo fija el servidor, no el navegador), y no un local que venga en
   * el pedido.
   */
  autorizar(accion: AccionDelTraspaso, quien: QuienLoHace, nombres?: Partial<LocalesDelTraspaso>): void {
    if (quien.esAdmin) return;
    const delLocal = accion === 'recibir' ? this.props.destinoId : this.props.origenId;
    if (quien.localActivo === delLocal) return;
    const nombre = accion === 'recibir' ? nombres?.destino?.nombre : nombres?.origen?.nombre;
    throw new TraspasoDeOtroLocalException(accion, nombre ?? null);
  }

  /** La mercadería sale del origen. */
  enviar(quien: QuienLoHace, ahora: Date, locales: LocalesDelTraspaso): MovimientoDelTraspaso[] | null {
    if (this.props.estado === 'anulado') throw new TraspasoEnOtroEstadoException('enviar', 'anulado');
    if (this.props.estado !== 'borrador') return null;
    this.props.estado = 'enviado';
    this.props.enviadoPor = quien.usuarioId;
    this.props.enviadoEl = ahora;
    this.record(
      new TraspasoEnviado(
        this.id.toString(),
        ahora,
        this.datos(locales),
        this.props.lineas.length,
        redondear(this.props.lineas.reduce((s, l) => s + l.enviada, 0)),
        this.guia(locales, ahora),
      ),
    );
    return this.props.lineas.map((linea) => ({
      sucursalId: this.props.origenId,
      productoId: linea.productoId,
      numeroLinea: linea.numeroLinea,
      tipo: 'salida',
      motivo: 'traspaso_salida',
      cantidad: linea.enviada,
      referenciaId: this.referencia(linea, 'sale'),
      permitirNegativo: false,
      abrirSiNoHay: false,
    }));
  }

  /**
   * Llegó al destino. `recibidas` dice cuánto llegó de cada línea (por número
   * de línea); lo que no viene se da por llegado completo. Entra lo enviado y
   * sale como merma lo que faltó.
   */
  recibir(
    recibidas: ReadonlyMap<number, number>,
    quien: QuienLoHace,
    ahora: Date,
    locales: LocalesDelTraspaso,
    deUna = false,
  ): MovimientoDelTraspaso[] | null {
    const estado = this.props.estado;
    if (estado === 'recibido' || estado === 'recibido_con_diferencias') return null;
    if (estado !== 'enviado') throw new TraspasoEnOtroEstadoException('recibir', estado);

    // Primero se validan TODAS, después se toca: un número malo en la tercera
    // línea no puede dejar las dos primeras marcadas.
    const llegaron = this.props.lineas.map((linea) => {
      const dicho = recibidas.get(linea.numeroLinea);
      const llego = dicho === undefined ? linea.enviada : redondear(dicho);
      if (!Number.isFinite(llego) || llego < 0 || llego > linea.enviada) {
        throw new TraspasoCantidadRecibidaInvalidaException(linea.descripcion, linea.enviada);
      }
      return llego;
    });

    const movimientos: MovimientoDelTraspaso[] = [];
    const faltantes: FaltanteDelTraspaso[] = [];
    let costoFaltante = 0;
    let algunoConCosto = false;
    this.props.lineas.forEach((linea, i) => {
      linea.recibida = llegaron[i];
      movimientos.push({
        sucursalId: this.props.destinoId,
        productoId: linea.productoId,
        numeroLinea: linea.numeroLinea,
        tipo: 'entrada',
        motivo: 'traspaso_entrada',
        cantidad: linea.enviada,
        referenciaId: this.referencia(linea, 'entra'),
        permitirNegativo: false,
        abrirSiNoHay: true,
      });
      const falta = redondear(linea.enviada - llegaron[i]);
      if (falta > 0) {
        movimientos.push({
          sucursalId: this.props.destinoId,
          productoId: linea.productoId,
          numeroLinea: linea.numeroLinea,
          tipo: 'salida',
          motivo: 'merma',
          cantidad: falta,
          referenciaId: this.referencia(linea, 'faltante'),
          permitirNegativo: true,
          abrirSiNoHay: false,
        });
        faltantes.push({ productoId: linea.productoId, descripcion: linea.descripcion, cantidad: falta, unidad: linea.unidad });
        if (linea.costoUnitario !== null) {
          algunoConCosto = true;
          costoFaltante += Math.round(falta * linea.costoUnitario);
        }
      }
    });

    this.props.estado = faltantes.length > 0 ? 'recibido_con_diferencias' : 'recibido';
    this.props.recibidoPor = quien.usuarioId;
    this.props.recibidoEl = ahora;
    this.record(
      new TraspasoRecibido(
        this.id.toString(),
        ahora,
        this.datos(locales),
        faltantes.length > 0,
        redondear(llegaron.reduce((s, n) => s + n, 0)),
        deUna,
      ),
    );
    if (faltantes.length > 0) {
      this.record(
        new TraspasoConFaltante(this.id.toString(), ahora, this.datos(locales), faltantes, algunoConCosto ? costoFaltante : null),
      );
    }
    return movimientos;
  }

  /**
   * "ENVIAR Y RECIBIR DE UNA", solo para el administrador (decisión del
   * 18-10): el que lleva la mercadería él mismo en el auto no tiene a nadie
   * del otro lado para recibir. Llega todo lo que se mandó.
   */
  enviarYRecibir(quien: QuienLoHace, ahora: Date, locales: LocalesDelTraspaso): MovimientoDelTraspaso[] | null {
    const salen = this.enviar(quien, ahora, locales) ?? [];
    const entran = this.recibir(new Map(), quien, ahora, locales, true);
    if (entran === null && salen.length === 0) return null;
    return [...salen, ...(entran ?? [])];
  }

  /**
   * Anular mientras no se reciba. Si ya había salido, la mercadería VUELVE AL
   * ORIGEN (al estante de donde salió), no al local de quien anula.
   */
  anular(quien: QuienLoHace, ahora: Date, locales: LocalesDelTraspaso): MovimientoDelTraspaso[] | null {
    const estado = this.props.estado;
    if (estado === 'anulado') return null;
    if (estado !== 'borrador' && estado !== 'enviado') throw new TraspasoEnOtroEstadoException('anular', estado);
    const yaHabiaSalido = estado === 'enviado';
    this.props.estado = 'anulado';
    this.props.anuladoPor = quien.usuarioId;
    this.props.anuladoEl = ahora;
    this.record(new TraspasoAnulado(this.id.toString(), ahora, this.datos(locales), yaHabiaSalido));
    if (!yaHabiaSalido) return [];
    return this.props.lineas.map((linea) => ({
      sucursalId: this.props.origenId,
      productoId: linea.productoId,
      numeroLinea: linea.numeroLinea,
      tipo: 'entrada',
      motivo: 'traspaso_entrada',
      cantidad: linea.enviada,
      referenciaId: this.referencia(linea, 'vuelve'),
      // Si en el origen se cerró la ficha mientras viajaba, se reabre: lo que
      // vuelve tiene que tener dónde quedar.
      permitirNegativo: false,
      abrirSiNoHay: true,
    }));
  }

  /** La línea con ese número, para armar los mensajes con su nombre. */
  linea(numeroLinea: number): LineaTraspaso | undefined {
    return this.props.lineas.find((l) => l.numeroLinea === numeroLinea);
  }

  get numero(): number {
    return this.props.numero;
  }
  get origenId(): string {
    return this.props.origenId;
  }
  get destinoId(): string {
    return this.props.destinoId;
  }
  get estado(): EstadoTraspaso {
    return this.props.estado;
  }
  get lineas(): ReadonlyArray<LineaTraspaso> {
    return this.props.lineas;
  }
  get nota(): string | null {
    return this.props.nota;
  }
  get creadoPor(): string | null {
    return this.props.creadoPor;
  }
  get creadoEl(): Date {
    return this.props.creadoEl;
  }
  get enviadoPor(): string | null {
    return this.props.enviadoPor;
  }
  get enviadoEl(): Date | null {
    return this.props.enviadoEl;
  }
  get recibidoPor(): string | null {
    return this.props.recibidoPor;
  }
  get recibidoEl(): Date | null {
    return this.props.recibidoEl;
  }
  get anuladoPor(): string | null {
    return this.props.anuladoPor;
  }
  get anuladoEl(): Date | null {
    return this.props.anuladoEl;
  }
  get claveIdempotencia(): string | null {
    return this.props.claveIdempotencia;
  }
  get guiaDteId(): string | null {
    return this.props.guiaDteId;
  }

  /** `traspaso:{id}:{línea}:{sale|entra|faltante|vuelve}`: una por hecho, para no duplicar. */
  private referencia(linea: LineaTraspaso, que: 'sale' | 'entra' | 'faltante' | 'vuelve'): string {
    return `traspaso:${this.id.toString()}:${linea.numeroLinea}:${que}`;
  }

  private datos(locales: LocalesDelTraspaso): DatosDelTraspaso {
    return {
      numero: this.props.numero,
      origenId: this.props.origenId,
      destinoId: this.props.destinoId,
      origenNombre: locales.origen.nombre,
      destinoNombre: locales.destino.nombre,
    };
  }

  /** La guía que acompaña a la mercadería (ver `BloqueGuia`), valorizada al costo copiado. */
  private guia(locales: LocalesDelTraspaso, ahora: Date): BloqueGuia {
    const lineas = this.props.lineas.map((l) => ({
      numeroLinea: l.numeroLinea,
      productoId: l.productoId,
      descripcion: l.descripcion,
      cantidad: l.enviada,
      unidad: l.unidad,
      precioUnitario: l.costoUnitario ?? 0,
      exenta: false,
    }));
    const neto = lineas.reduce((s, l) => s + Math.round(l.cantidad * l.precioUnitario), 0);
    const iva = Math.round(neto * TASA_IVA);
    return {
      indicadorTraslado: 5,
      tipoDespacho: null,
      receptor: { esElMismoNegocio: true },
      origen: locales.origen,
      destino: locales.destino,
      lineas,
      totales: { neto, exento: 0, iva, total: neto + iva },
      fecha: ahora.toISOString(),
    };
  }
}
