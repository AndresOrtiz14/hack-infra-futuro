import { DomainEvent } from '@shared/domain/domain-event';

/** Un local, como lo nombran los eventos del traspaso. */
export interface LocalDelTraspaso {
  sucursalId: string;
  nombre: string | null;
  direccion: string | null;
  /** Va con la dirección en la guía electrónica. Opcional: los eventos de antes no la traen. */
  comuna?: string | null;
}

/** Un renglón de la guía: lo que dice el papel que acompaña a la mercadería. */
export interface LineaDeLaGuia {
  numeroLinea: number;
  productoId: string;
  descripcion: string;
  cantidad: number;
  unidad: string;
  /** El costo del producto al enviar, en pesos y sin IVA. 0 si no tenía costo cargado. */
  precioUnitario: number;
  exenta: boolean;
}

/**
 * LO QUE NECESITA UNA GUÍA DE DESPACHO PARA ACOMPAÑAR ESTE TRASLADO.
 *
 * Es el contrato con la guía electrónica al SII: fiscal escucha
 * `traspaso.enviado` y, si el negocio emite y tiene folios de guía cargados,
 * emite con esto una guía de despacho electrónica (DTE 52) de traslado
 * interno (24-10-2026). Si no, el traspaso sale con su guía interna en papel,
 * como antes.
 *
 * - `indicadorTraslado` 5: traslado interno entre locales del mismo negocio.
 * - `tipoDespacho` va vacío: en un traslado interno nadie le compra a nadie, y
 *   si hay que declararlo lo decide el punto 5 con Camilo.
 * - `receptor`: en un traslado interno el receptor es el propio negocio.
 * - Valorizada al costo, sin IVA de por medio en los precios de las líneas.
 */
export interface BloqueGuia {
  indicadorTraslado: 5;
  tipoDespacho: number | null;
  receptor: { esElMismoNegocio: true };
  origen: LocalDelTraspaso;
  destino: LocalDelTraspaso;
  lineas: LineaDeLaGuia[];
  totales: { neto: number; exento: number; iva: number; total: number };
  /** Cuándo salió, en ISO. */
  fecha: string;
}

/** Lo común a los eventos del traspaso: cuál, de dónde a dónde. */
export interface DatosDelTraspaso {
  numero: number;
  origenId: string;
  destinoId: string;
  /** Los nombres van en el evento para que la bitácora y los avisos no consulten nada. */
  origenNombre: string | null;
  destinoNombre: string | null;
}

/**
 * La base de los cuatro: los datos van SUELTOS en el evento (no anidados),
 * porque el buzón los guarda como JSON y quien escucha los lee campo por campo
 * sin importar esta clase (la bitácora, los avisos, el punto 5).
 */
abstract class EventoDeTraspaso implements DomainEvent {
  abstract readonly eventName: string;
  readonly numero: number;
  readonly origenId: string;
  readonly destinoId: string;
  readonly origenNombre: string | null;
  readonly destinoNombre: string | null;

  constructor(
    readonly aggregateId: string,
    readonly occurredOn: Date,
    datos: DatosDelTraspaso,
  ) {
    this.numero = datos.numero;
    this.origenId = datos.origenId;
    this.destinoId = datos.destinoId;
    this.origenNombre = datos.origenNombre;
    this.destinoNombre = datos.destinoNombre;
  }
}

/**
 * La mercadería salió del origen y está en camino. Lleva la guía (ver
 * `BloqueGuia`) para que el punto 5 la emita al SII cuando corresponda.
 */
export class TraspasoEnviado extends EventoDeTraspaso {
  readonly eventName = 'traspaso.enviado';

  constructor(
    aggregateId: string,
    occurredOn: Date,
    datos: DatosDelTraspaso,
    /** Cuántos productos distintos y cuántas unidades en total. */
    readonly lineas: number,
    readonly unidades: number,
    readonly guia: BloqueGuia,
  ) {
    super(aggregateId, occurredOn, datos);
  }
}

/** Llegó al destino. Si faltó algo, además va `traspaso.con-faltante`. */
export class TraspasoRecibido extends EventoDeTraspaso {
  readonly eventName = 'traspaso.recibido';

  constructor(
    aggregateId: string,
    occurredOn: Date,
    datos: DatosDelTraspaso,
    readonly conDiferencias: boolean,
    /** Las que llegaron de verdad. */
    readonly unidades: number,
    /** `true` cuando lo hizo el administrador en un solo paso con el envío. */
    readonly deUna: boolean,
  ) {
    super(aggregateId, occurredOn, datos);
  }
}

export interface FaltanteDelTraspaso {
  productoId: string;
  descripcion: string;
  cantidad: number;
  unidad: string;
}

/**
 * LO QUE NO LLEGÓ, como plata: quedó anotado como merma en el destino
 * ("faltó en el traspaso"). Es un evento aparte del recibido porque tiene sus
 * propias reacciones: el aviso al administrador y la línea de merma en la
 * bitácora.
 */
export class TraspasoConFaltante extends EventoDeTraspaso {
  readonly eventName = 'traspaso.con-faltante';

  constructor(
    aggregateId: string,
    occurredOn: Date,
    datos: DatosDelTraspaso,
    readonly faltantes: FaltanteDelTraspaso[],
    /** Al costo copiado al enviar; `null` si ningún producto que faltó tenía costo. */
    readonly costo: number | null,
  ) {
    super(aggregateId, occurredOn, datos);
  }
}

/** Se anuló antes de recibirse: si ya había salido, volvió al origen. */
export class TraspasoAnulado extends EventoDeTraspaso {
  readonly eventName = 'traspaso.anulado';

  constructor(
    aggregateId: string,
    occurredOn: Date,
    datos: DatosDelTraspaso,
    readonly yaHabiaSalido: boolean,
  ) {
    super(aggregateId, occurredOn, datos);
  }
}
