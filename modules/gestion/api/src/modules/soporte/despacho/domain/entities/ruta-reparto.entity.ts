import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ErrorDeDespacho, PedidoYaEntregadoEnLaRutaException } from '../../despacho.exceptions';

export const ESTADOS_RUTA = ['armada', 'en_calle', 'cerrada'] as const;
export type EstadoRuta = (typeof ESTADOS_RUTA)[number];

/**
 * Cómo terminó cada parada.
 *
 * `no_estaba` y `rechazo` existen porque son la mitad del día del repartidor, y
 * si la única opción fuera "entregado" el sistema mentiría: el pedido volvería
 * al depósito sin que nadie sepa por qué.
 */
export const ESTADOS_PARADA = ['por_entregar', 'entregada', 'no_estaba', 'rechazo'] as const;
export type EstadoParada = (typeof ESTADOS_PARADA)[number];

export class RutaCerradaException extends ErrorDeDespacho {
  readonly code = 'RUTA_CERRADA';

  constructor() {
    super('La ruta ya se cerró: no se le pueden agregar paradas ni cambiar entregas.');
  }
}

export class RutaSinParadasException extends ErrorDeDespacho {
  readonly code = 'RUTA_SIN_PARADAS';

  constructor() {
    super('Una ruta sin pedidos no se puede sacar a la calle.');
  }
}

export class CobroSinEntregaException extends ErrorDeDespacho {
  readonly code = 'COBRO_SIN_ENTREGA';

  constructor() {
    super('Solo se cobra lo que se entregó: una entrega fallida no puede traer plata.');
  }
}

export class CobroDeParadaInvalidoException extends ErrorDeDespacho {
  readonly code = 'COBRO_DE_PARADA_INVALIDO';

  constructor() {
    super('Lo que se cobró en la puerta tiene que ser mayor que cero.');
  }
}

export class ParadaNoEncontradaException extends ErrorDeDespacho {
  readonly code = 'PARADA_NO_ENCONTRADA';

  constructor(pedidoId: string) {
    super(`El pedido ${pedidoId} no está en esta ruta.`);
  }
}

export interface Parada {
  id: UniqueEntityId;
  pedidoId: UniqueEntityId;
  /** El orden en que el repartidor las va a hacer. Empieza en 1. */
  orden: number;
  estado: EstadoParada;
  notas: string | null;
  /**
   * LO QUE COBRÓ EN LA PUERTA. `null` = no cobró (quedó fiado o no entregó).
   *
   * Es el agujero más grande que tenía el rubro: la ruta marcaba "entregado" y
   * no había dónde decir que cobró ni con qué, así que la plata del día viajaba
   * en un cuaderno, que es justo lo que el sistema venía a reemplazar.
   */
  cobrado: number | null;
  /** Con qué le pagaron. Sin esto la rendición no se puede contar contra el cajón. */
  medioPago: string | null;
  /**
   * LOS CAJONES Y SIFONES QUE VIAJAN.
   *
   * El envase retornable que ya existía es de mostrador: se cobra y se devuelve
   * ahí mismo. En la distribuidora el envase VIAJA: salen 40 cajones, se dejan
   * 12 en un cliente, se traen 8 vacíos del otro, y hay que saber cuántos
   * quedaron en la calle y en poder de quién. Sin esto se lleva en una libreta
   * y se pierden todos los años unos cuantos.
   */
  envasesDejados: number;
  envasesRecuperados: number;
  /**
   * LO QUE EL CLIENTE NO SE QUEDÓ.
   *
   * En el reparto de pan la entrega es parcial la mitad de las veces: salieron
   * 200 marraquetas, el almacén se queda con 170 y devuelve 30. Con una parada
   * que solo puede estar "entregada" o "rechazada", esas 30 se facturaban igual
   * y el panadero las descubría al cuadrar a fin de mes.
   *
   * Va POR PRODUCTO y no como un número suelto: un pedido lleva marraqueta,
   * hallulla y dulces, y "volvieron 30" no dice de qué.
   */
  devoluciones: Array<{ productoId: string; cantidad: number }>;
}

export interface RutaRepartoProps {
  nombre: string;
  fecha: Date;
  estado: EstadoRuta;
  repartidorId: UniqueEntityId | null;
  paradas: Parada[];
}

/**
 * Una hoja de ruta: los pedidos que un camión lleva un día, en orden.
 *
 * NO decide el orden por su cuenta: lo pone quien arma la ruta, que es el que
 * conoce el barrio. Un orden calculado por distancia en línea recta manda al
 * repartidor a cruzar la ciudad dos veces.
 */
export class RutaReparto extends AggregateRoot<RutaRepartoProps> {
  private constructor(props: RutaRepartoProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(datos: {
    nombre: string;
    fecha: Date;
    repartidorId?: string | null;
    pedidoIds: string[];
  }): RutaReparto {
    const ruta = new RutaReparto({
      nombre: datos.nombre.trim(),
      fecha: datos.fecha,
      estado: 'armada',
      repartidorId:
        datos.repartidorId != null ? UniqueEntityId.desde(datos.repartidorId) : null,
      paradas: [],
    });
    datos.pedidoIds.forEach((pedidoId) => ruta.agregarParada(pedidoId));
    return ruta;
  }

  static desdePersistencia(props: RutaRepartoProps, id: UniqueEntityId): RutaReparto {
    return new RutaReparto(props, id);
  }

  get nombre(): string {
    return this.props.nombre;
  }

  get fecha(): Date {
    return this.props.fecha;
  }

  get estado(): EstadoRuta {
    return this.props.estado;
  }

  get repartidorId(): UniqueEntityId | null {
    return this.props.repartidorId;
  }

  get paradas(): ReadonlyArray<Parada> {
    return this.props.paradas;
  }

  /** Cuántas quedan por hacer. Es lo que el dueño mira mientras el camión está afuera. */
  get pendientes(): number {
    return this.props.paradas.filter((p) => p.estado === 'por_entregar').length;
  }

  agregarParada(pedidoId: string): void {
    this.exigirAbierta();
    this.props.paradas.push({
      id: UniqueEntityId.crear(),
      pedidoId: UniqueEntityId.desde(pedidoId),
      orden: this.props.paradas.length + 1,
      estado: 'por_entregar',
      notas: null,
      cobrado: null,
      medioPago: null,
      envasesDejados: 0,
      envasesRecuperados: 0,
      devoluciones: [],
    });
  }

  /**
   * EL PEDIDO ANULADO SALE DE LA RUTA (revisión del 28-11-2026). Antes quedaba
   * como parada y, al marcarla "Entregada", salía su boleta igual; con guía,
   * "Salió el camión" le emitía la guía. Devuelve si lo sacó.
   *
   * - La ruta cerrada no se toca: lo que quedó, ya volvió en el camión.
   * - La parada que ya se marcó "no estaba" o "rechazó" queda, como lo que pasó.
   * - La entregada no sale: ya tiene su boleta.
   */
  sacarPedido(pedidoId: string): boolean {
    if (this.props.estado === 'cerrada') return false;
    const parada = this.props.paradas.find((p) => p.pedidoId.toString() === pedidoId);
    if (parada === undefined || parada.estado === 'no_estaba' || parada.estado === 'rechazo') return false;
    if (parada.estado === 'entregada') throw new PedidoYaEntregadoEnLaRutaException();
    // Las que siguen suben un lugar: el orden es el del recorrido.
    this.props.paradas = this.props.paradas
      .filter((p) => p !== parada)
      .map((p, indice) => ({ ...p, orden: indice + 1 }));
    return true;
  }

  /** El camión salió. A partir de acá se marcan las entregas. */
  sacarALaCalle(): void {
    this.exigirAbierta();
    if (this.props.paradas.length === 0) {
      throw new RutaSinParadasException();
    }
    this.props.estado = 'en_calle';
  }

  /**
   * Cómo terminó una parada.
   *
   * Se puede marcar sin haber sacado la ruta a la calle: el repartidor que sale
   * apurado no siempre aprieta el botón de salida, y perder la entrega por eso
   * sería castigarlo por trabajar.
   */
  marcarParada(
    pedidoId: string,
    estado: EstadoParada,
    notas?: string | null,
    cobro?: { monto: number; medioPago: string } | null,
    /** Los cajones que dejó ahí y los vacíos que trajo de vuelta. */
    envases?: { dejados: number; recuperados: number } | null,
    /** Lo que el cliente NO se quedó, por producto. */
    devoluciones?: Array<{ productoId: string; cantidad: number }> | null,
  ): void {
    this.exigirAbierta();
    const parada = this.props.paradas.find((p) => p.pedidoId.toString() === pedidoId);
    if (parada === undefined) {
      throw new ParadaNoEncontradaException(pedidoId);
    }
    // Solo se cobra lo que se entregó. Anotar plata en una entrega fallida es
    // plata que nadie va a poder explicar al cerrar el día.
    if (cobro != null && estado !== 'entregada') {
      throw new CobroSinEntregaException();
    }
    if (cobro != null && (!Number.isFinite(cobro.monto) || Math.round(cobro.monto) <= 0)) {
      throw new CobroDeParadaInvalidoException();
    }
    parada.estado = estado;
    const limpias = (notas ?? '').trim();
    parada.notas = limpias === '' ? null : limpias;
    // Si la parada deja de estar entregada, la plata se va con ella: quedaría
    // sumando en la rendición sin ninguna entrega detrás.
    parada.cobrado = cobro == null ? null : Math.round(cobro.monto);
    parada.medioPago = cobro == null ? null : cobro.medioPago;
    if (envases !== undefined && envases !== null) {
      parada.envasesDejados = Math.max(0, Math.round(envases.dejados));
      parada.envasesRecuperados = Math.max(0, Math.round(envases.recuperados));
    }
    // Lo devuelto solo tiene sentido sobre una entrega: si no entregó nada,
    // volvió el pedido entero y eso ya lo dice el estado.
    parada.devoluciones =
      estado === 'entregada' && devoluciones !== undefined && devoluciones !== null
        ? devoluciones.filter((d) => d.cantidad > 0)
        : [];
    if (this.props.estado === 'armada') {
      this.props.estado = 'en_calle';
    }
  }

  /**
   * LO QUE TRAE EL CAMIÓN, separado por medio de pago.
   *
   * Separado y no un total a secas porque es contra esto que se cuenta el
   * cajón: el efectivo se cuenta con la mano y la transferencia se mira en el
   * banco. Un total mezclado no se puede verificar contra nada.
   */
  cobradoPorMedio(): Map<string, number> {
    const porMedio = new Map<string, number>();
    for (const parada of this.props.paradas) {
      if (parada.cobrado === null || parada.medioPago === null) continue;
      porMedio.set(parada.medioPago, (porMedio.get(parada.medioPago) ?? 0) + parada.cobrado);
    }
    return porMedio;
  }

  /** Todo lo que se cobró en la calle, sin separar. */
  get totalCobrado(): number {
    return this.props.paradas.reduce((suma, p) => suma + (p.cobrado ?? 0), 0);
  }

  /** Cuántos envases quedaron afuera hoy: los que se dejaron menos los que volvieron. */
  get envasesEnLaCalle(): number {
    return this.props.paradas.reduce(
      (suma, p) => suma + p.envasesDejados - p.envasesRecuperados,
      0,
    );
  }

  /**
   * Se cerró el día. Lo que quedó `por_entregar` pasa a `no_estaba`: el camión
   * volvió y esa mercadería está de nuevo en el depósito, así que dejarla
   * "pendiente" mentiría sobre lo que hay en la calle.
   */
  cerrar(): void {
    this.exigirAbierta();
    this.props.paradas.forEach((parada) => {
      if (parada.estado === 'por_entregar') {
        parada.estado = 'no_estaba';
      }
    });
    this.props.estado = 'cerrada';
  }

  private exigirAbierta(): void {
    if (this.props.estado === 'cerrada') {
      throw new RutaCerradaException();
    }
  }
}
