import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { RutaCerradaException, RutaReparto, type EstadoParada } from '../domain/entities/ruta-reparto.entity';
import { RutaRepartoRepository } from '../domain/repositories/ruta-reparto.repository';
import {
  DevolucionQueNoCalzaConElPedidoException,
  PedidoAnuladoException,
  PedidoNoEncontradoException,
  RenglonSinPrecioException,
  RutaNoEncontradaException,
} from '../despacho.exceptions';
import { MovimientoDeCajaPort } from './ports/movimiento-de-caja.port';
import { DocumentoDePedidoPort, ItemParaDocumentar } from './ports/documento-de-pedido.port';
import { DatosDeVentaDelProducto, PreciosDelCatalogoPort, cantidadesPorProducto } from './ports/precios-del-catalogo.port';
import { Pedido } from '../domain/entities/pedido.entity';
import { CircuitoDeDespachoPort } from './ports/circuito-de-despacho.port';
import { GuiaDePedidoPort } from './ports/guia-de-pedido.port';
import { PedidoRepository } from '../domain/repositories/pedido.repository';

export interface RutaDTO {
  id: string;
  nombre: string;
  fecha: string;
  estado: string;
  repartidorId: string | null;
  /** Cuántas paradas quedan por hacer: es lo que se mira con el camión afuera. */
  pendientes: number;
  paradas: Array<{
    pedidoId: string;
    orden: number;
    estado: string;
    notas: string | null;
    /** Lo que cobró en la puerta. `null` = no cobró. */
    cobrado: number | null;
    medioPago: string | null;
    /** Los cajones que dejó ahí y los vacíos que trajo. */
    envasesDejados: number;
    envasesRecuperados: number;
  }>;
  /** Lo que trae el camión, separado por medio de pago. */
  cobradoPorMedio: Array<{ medioPago: string; monto: number }>;
  /** Todo lo cobrado en la calle, sin separar. */
  totalCobrado: number;
  /** Cuántos envases quedaron afuera hoy: los dejados menos los que volvieron. */
  envasesEnLaCalle: number;
}

function aDTO(ruta: RutaReparto): RutaDTO {
  return {
    id: ruta.id.toString(),
    nombre: ruta.nombre,
    fecha: ruta.fecha.toISOString().slice(0, 10),
    estado: ruta.estado,
    repartidorId: ruta.repartidorId?.toString() ?? null,
    pendientes: ruta.pendientes,
    paradas: ruta.paradas.map((p) => ({
      pedidoId: p.pedidoId.toString(),
      orden: p.orden,
      estado: p.estado,
      notas: p.notas,
      cobrado: p.cobrado,
      medioPago: p.medioPago,
      envasesDejados: p.envasesDejados,
      envasesRecuperados: p.envasesRecuperados,
    })),
    cobradoPorMedio: [...ruta.cobradoPorMedio()].map(([medioPago, monto]) => ({
      medioPago,
      monto,
    })),
    totalCobrado: ruta.totalCobrado,
    envasesEnLaCalle: ruta.envasesEnLaCalle,
  };
}

/**
 * Arma la ruta con los pedidos EN EL ORDEN QUE SE MANDAN.
 *
 * No se calcula: lo pone quien arma la ruta, que conoce el barrio. Un orden por
 * distancia en línea recta manda al repartidor a cruzar la ciudad dos veces.
 */
export class ArmarRutaUseCase {
  constructor(
    private readonly rutas: RutaRepartoRepository,
    /** Para no subir a la ruta un pedido que no es de este negocio. */
    private readonly pedidos?: PedidoRepository,
  ) {}

  async execute(input: {
    nombre: string;
    fecha: string;
    repartidorId?: string | null;
    pedidoIds: string[];
  }): Promise<{ id: string }> {
    // CADA PEDIDO TIENE QUE SER DE ESTE NEGOCIO (29-11-2026). La ruta guardaba
    // los ids tal como llegaban: por la API se armaba una ruta con el pedido de
    // otro negocio. El repositorio busca solo en el negocio de la sesión, así
    // que el de otro no aparece, igual que el que no existe.
    if (this.pedidos !== undefined) {
      for (const pedidoId of input.pedidoIds) {
        if ((await this.pedidos.buscarPorId(UniqueEntityId.desde(pedidoId))) === null) {
          throw new PedidoNoEncontradoException(pedidoId);
        }
      }
    }
    const ruta = RutaReparto.crear({
      nombre: input.nombre,
      fecha: new Date(`${input.fecha}T12:00:00`),
      repartidorId: input.repartidorId ?? null,
      pedidoIds: input.pedidoIds,
    });
    await this.rutas.guardar(ruta);
    return { id: ruta.id.toString() };
  }
}

export class ListarRutasDelDiaUseCase {
  constructor(private readonly rutas: RutaRepartoRepository) {}

  async execute(fecha: string): Promise<RutaDTO[]> {
    return (await this.rutas.listarDelDia(new Date(`${fecha}T12:00:00`))).map(aDTO);
  }
}

/**
 * LA CLAVE DE LA BOLETA DE UN PEDIDO: una sola por pedido, aunque se marque la
 * entrega dos veces o se reintente después de un corte.
 */
export function claveDeLaBoletaDelPedido(pedidoId: string): string {
  return `reparto:pedido:${pedidoId.toLowerCase()}`;
}

/**
 * LA CLAVE DE LA BOLETA FIADA, aparte de la del contado (29-11-2026). Si el
 * tope del cliente frena la venta a crédito, su borrador queda con esta clave
 * y el repartidor todavía puede cobrarla en la puerta: con una sola clave, el
 * reintento al contado recuperaba el borrador a crédito y volvía a chocar con
 * el tope para siempre.
 */
export function claveDeLaBoletaFiadaDelPedido(pedidoId: string): string {
  return `${claveDeLaBoletaDelPedido(pedidoId)}:fiado`;
}

export class MarcarParadaUseCase {
  constructor(
    private readonly rutas: RutaRepartoRepository,
    /** Para el circuito `al_entregar`: la venta sale al marcar la entrega. */
    private readonly pedidos?: PedidoRepository,
    private readonly documentos?: DocumentoDePedidoPort,
    private readonly circuito?: CircuitoDeDespachoPort,
    /** Para los renglones sin precio y el IVA de cada producto. */
    private readonly precios?: PreciosDelCatalogoPort,
  ) {}

  async execute(input: {
    rutaId: string;
    pedidoId: string;
    estado: EstadoParada;
    notas?: string | null;
    /**
     * Lo que cobró en la puerta. Ausente = no cobró (quedó fiado, o no entregó).
     *
     * La plata NO entra a la caja acá: se queda anotada en la parada hasta que
     * el camión vuelve y rinde. Meterla al cerrar la venta diría que está en el
     * cajón cuando todavía está en el bolsillo del repartidor.
     */
    cobro?: { monto: number; medioPago: string } | null;
    /** Los cajones que dejó ahí y los vacíos que trajo de vuelta. */
    envases?: { dejados: number; recuperados: number } | null;
    /** Lo que el cliente NO se quedó, por producto. */
    devoluciones?: Array<{ productoId: string; cantidad: number }> | null;
  }): Promise<void> {
    await this.comprobarLoDevuelto(input);
    // CON LA RUTA TOMADA Y LA BOLETA ANTES DE DAR LA PARADA POR ENTREGADA
    // (re-auditoría del 19-10). Antes se guardaba la parada "entregada" y
    // recién después salía la boleta: si fallaba, la parada quedaba entregada
    // sin documento y nadie la volvía a emitir; y dos toques a la vez, o dos
    // paradas de la misma ruta marcadas al mismo tiempo, se pisaban.
    //
    // Ahora todo pasa con la fila de la ruta tomada, y la ruta se guarda al
    // final: si la boleta no sale, la parada no queda marcada. La boleta lleva
    // la clave del pedido, así que el reintento (o el segundo toque que entró
    // antes del candado) recupera la misma en vez de emitir otra.
    const hecho = await this.rutas.conCandado(UniqueEntityId.desde(input.rutaId), async (ruta) => {
      ruta.marcarParada(
        input.pedidoId,
        input.estado,
        input.notas ?? null,
        input.cobro ?? null,
        input.envases ?? null,
        input.devoluciones ?? null,
      );
      // EL DOCUMENTO DE LA ENTREGA, si el negocio trabaja así.
      //
      // En `al_entregar` la boleta sale acá y el stock baja acá: la mercadería
      // se considera en el depósito hasta que se entrega, así que lo que vuelve
      // rechazado nunca salió y no hay nada que reponer.
      //
      // En `con_guia` no se hace nada: la mercadería ya salió con la guía al
      // cargar el camión, y la factura se emite después en la oficina.
      const documento = await this.documentoDeLaEntrega(input);
      if (documento === null || this.documentos === undefined || this.pedidos === undefined) return true;
      // ENTREGADA SIN COBRO ES FIADA (29-11-2026): sale a crédito a la cuenta
      // del cliente y pasa por su tope, como en Vender. Antes salía al contado
      // sin cobro, el tope no frenaba al repartidor y la deuda no aparecía
      // como fiado.
      const fiada = input.cobro == null;
      const venta = await this.documentos.emitirVenta({
        clienteId: documento.pedido.clienteId.toString(),
        items: documento.items,
        clave: fiada ? claveDeLaBoletaFiadaDelPedido(input.pedidoId) : claveDeLaBoletaDelPedido(input.pedidoId),
        fiado: fiada,
      });
      documento.pedido.entregar(UniqueEntityId.desde(venta.ventaId));
      await this.pedidos.guardar(documento.pedido);
      return true;
    });
    if (hecho === null) throw new RutaNoEncontradaException(input.rutaId);
  }

  /**
   * LO DEVUELTO NO PUEDE PASAR LO QUE SALIÓ (29-11-2026).
   *
   * Antes se guardaba lo que dijera la pantalla: un producto que no venía en el
   * pedido, o 300 marraquetas "devueltas" de las 200 que salieron. En el
   * circuito con guía eso entra al stock al cerrar la ruta, y lo inflaba. Se
   * compara por producto, sumando los renglones del mismo producto.
   */
  private async comprobarLoDevuelto(input: {
    pedidoId: string;
    estado: EstadoParada;
    devoluciones?: Array<{ productoId: string; cantidad: number }> | null;
  }): Promise<void> {
    const devueltas = (input.devoluciones ?? []).filter((d) => d.cantidad > 0);
    // Lo devuelto solo cuenta sobre una entrega: en las otras la parada lo descarta.
    if (input.estado !== 'entregada' || devueltas.length === 0 || this.pedidos === undefined) return;
    const pedido = await this.pedidos.buscarPorId(UniqueEntityId.desde(input.pedidoId));
    if (pedido === null) throw new PedidoNoEncontradoException(input.pedidoId);

    const llevaba = new Map<string, { descripcion: string; cantidad: number }>();
    for (const item of pedido.items) {
      if (item.productoId === null) continue;
      const id = item.productoId.toString();
      const antes = llevaba.get(id);
      llevaba.set(id, { descripcion: antes?.descripcion ?? item.descripcion, cantidad: (antes?.cantidad ?? 0) + item.cantidad });
    }
    const devuelto = new Map<string, number>();
    for (const d of devueltas) devuelto.set(d.productoId, (devuelto.get(d.productoId) ?? 0) + d.cantidad);

    for (const [productoId, cantidad] of devuelto) {
      const delPedido = llevaba.get(productoId);
      if (delPedido === undefined) throw new DevolucionQueNoCalzaConElPedidoException(null);
      // Tres decimales, como el stock: 0,1 + 0,2 no puede pasar 0,3 por el flotante.
      if (Math.round(cantidad * 1000) > Math.round(delPedido.cantidad * 1000)) {
        throw new DevolucionQueNoCalzaConElPedidoException({
          descripcion: delPedido.descripcion,
          llevaba: delPedido.cantidad,
          devuelto: cantidad,
        });
      }
    }
  }

  /**
   * LO QUE VA EN LA BOLETA DE LA ENTREGA, calculado ANTES de marcar la parada.
   *
   * En `al_entregar` la boleta sale acá y el stock baja acá: la mercadería se
   * considera en el depósito hasta que se entrega, así que lo que vuelve
   * rechazado nunca salió y no hay nada que reponer. En `con_guia` no se hace
   * nada: la mercadería ya salió con la guía y la factura se emite después.
   *
   * Va antes de guardar la parada porque puede negarse: un renglón sin precio
   * y sin producto de donde sacarlo no puede ir en una boleta (antes salía a
   * $0), y si la parada ya quedó "entregada" sin su boleta, nadie vuelve a
   * emitirla.
   */
  private async documentoDeLaEntrega(
    input: { pedidoId: string; estado: EstadoParada; devoluciones?: Array<{ productoId: string; cantidad: number }> | null },
  ): Promise<{ pedido: Pedido; items: ItemParaDocumentar[] } | null> {
    if (input.estado !== 'entregada') return null;
    if (this.pedidos === undefined || this.documentos === undefined) return null;
    if ((await this.circuito?.actual()) !== 'al_entregar') return null;

    const pedido = await this.pedidos.buscarPorId(UniqueEntityId.desde(input.pedidoId));
    // Ya documentado: marcar la entrega dos veces no puede emitir dos boletas
    // por la misma mercadería.
    if (pedido === null || pedido.documentoId !== null || pedido.items.length === 0) return null;
    // El anulado no se entrega: su boleta saldría ante el SII igual.
    if (pedido.estado === 'anulado') throw new PedidoAnuladoException();

    // SE FACTURA LO QUE SE QUEDÓ, no lo que salió. Si el almacén devolvió 30
    // marraquetas de las 200, la boleta dice 170: cobrar las 200 y arreglarlo
    // después con una nota de crédito es trabajo que nadie hace. Son las de
    // esta misma llamada: marcar la parada reemplaza las que tenía.
    const devueltoPorProducto = new Map(
      (input.devoluciones ?? []).filter((d) => d.cantidad > 0).map((d) => [d.productoId, d.cantidad]),
    );
    const delCatalogo =
      this.precios === undefined
        ? new Map<string, DatosDeVentaDelProducto>()
        : await this.precios.datosDe(
            pedido.items.flatMap((i) => (i.productoId === null ? [] : [i.productoId.toString()])),
            {
              clienteId: pedido.clienteId.toString(),
              cantidades: cantidadesPorProducto(
                pedido.items.map((i) => ({ productoId: i.productoId?.toString() ?? null, cantidad: i.cantidad })),
              ),
            },
          );
    const items = pedido.items
      .map((i) => {
        const productoId = i.productoId?.toString() ?? null;
        const catalogo = productoId === null ? undefined : delCatalogo.get(productoId);
        // El precio del pedido manda; sin él, el del mostrador para este
        // cliente (pactado, escalón o lista). Sin ninguno, no se inventa un $0.
        const precioUnitario = i.precioUnitario?.pesos ?? catalogo?.precio ?? null;
        return {
          productoId,
          descripcion: i.descripcion,
          cantidad: i.cantidad - (devueltoPorProducto.get(productoId ?? '') ?? 0),
          precioUnitario,
          tasaIva: catalogo?.tasaIva,
        };
      })
      // Lo que devolvió ENTERO no va en el documento: una línea en cero no
      // significa nada para el cliente ni para el SII.
      .filter((i) => i.cantidad > 0);
    const sinPrecio = items.find((i) => i.precioUnitario === null || i.precioUnitario <= 0);
    if (sinPrecio !== undefined) throw new RenglonSinPrecioException(sinPrecio.descripcion);
    if (items.length === 0) return null;
    return { pedido, items: items.map((i) => ({ ...i, precioUnitario: i.precioUnitario as number })) };
  }
}

export interface RendicionDeRuta {
  /** Cuántas paradas terminaron en cada estado. */
  entregadas: number;
  rechazos: number;
  noEstaba: number;
  /** Lo que trae el camión, separado por medio de pago. */
  cobradoPorMedio: Array<{ medioPago: string; monto: number }>;
  total: number;
  /** Cuántos envases quedaron en la calle en esta vuelta. */
  envasesEnLaCalle: number;
}

/**
 * VUELVE EL CAMIÓN Y RINDE.
 *
 * Es la otra mitad del cobro en la puerta: mientras el camión está afuera, la
 * plata cobrada está anotada pero NO en la caja, porque está en el bolsillo del
 * repartidor. Al cerrar la ruta entra de verdad, separada por medio de pago,
 * que es contra lo que se cuenta: el efectivo con la mano y la transferencia en
 * el banco.
 *
 * La cuenta destino se elige al cerrar y no antes: el que rinde es el que sabe
 * a qué caja entró la plata ese día.
 */
/**
 * EL CAMIÓN CARGA Y SALE.
 *
 * En el circuito `con_guia` es acá donde la mercadería deja el depósito de
 * verdad: sale una guía por pedido y el stock baja. Antes de esto, el sistema
 * decía que todo seguía en el depósito mientras andaba dando vueltas por la
 * ciudad, y el que contaba el stock a media tarde no entendía nada.
 *
 * En `al_entregar` no emite nada: ahí la mercadería se considera del depósito
 * hasta que se entrega.
 */
export class SacarRutaALaCalleUseCase {
  constructor(
    private readonly rutas: RutaRepartoRepository,
    private readonly guias?: GuiaDePedidoPort,
    private readonly circuito?: CircuitoDeDespachoPort,
  ) {}

  async execute(id: string): Promise<void> {
    const ruta = await this.rutas.buscarPorId(UniqueEntityId.desde(id));
    if (ruta === null) {
      throw new RutaNoEncontradaException(id);
    }
    ruta.sacarALaCalle();
    await this.rutas.guardar(ruta);

    if (this.guias !== undefined && (await this.circuito?.actual()) === 'con_guia') {
      for (const parada of ruta.paradas) {
        await this.guias.despachar(parada.pedidoId.toString());
      }
    }
  }
}

/**
 * LA CLAVE DEL COBRO DE UNA PARADA AL RENDIR: uno por parada, aunque el cierre
 * de la ruta se repita después de un corte.
 */
export function claveDelCobroDeLaParada(rutaId: string, pedidoId: string): string {
  return `reparto:ruta:${rutaId.toLowerCase()}:parada:${pedidoId.toLowerCase()}`;
}

export class CerrarRutaUseCase {
  constructor(
    private readonly rutas: RutaRepartoRepository,
    /** Opcional: una ruta sin cobros no necesita tocar la caja. */
    private readonly caja?: MovimientoDeCajaPort,
    private readonly pedidos?: PedidoRepository,
    private readonly documentos?: DocumentoDePedidoPort,
    private readonly guias?: GuiaDePedidoPort,
    private readonly circuito?: CircuitoDeDespachoPort,
  ) {}

  async execute(
    input: string | { id: string; cuentaId?: string | null; devolucionAMerma?: boolean },
  ): Promise<RendicionDeRuta> {
    const id = typeof input === 'string' ? input : input.id;
    const cuentaId = typeof input === 'string' ? null : (input.cuentaId ?? null);
    /**
     * Lo devuelto se PIERDE en vez de volver a la góndola.
     *
     * Es la diferencia del pan: lo que vuelve de un almacén ya es de ayer y
     * casi nunca se revende. El que reparte mercadería que no se vence lo deja
     * apagado y su devolución vuelve al depósito como siempre.
     */
    const aMerma = typeof input === 'string' ? false : (input.devolucionAMerma ?? false);

    // PRIMERO SE RINDE Y AL FINAL SE CIERRA (S36 y S44, auditoría del 12-11).
    // Antes la ruta se guardaba cerrada y recién después se devolvía lo que
    // volvió y se rendía la plata: si un cobro se rechazaba o la guía de un
    // pedido ya estaba facturada, la ruta quedaba cerrada, lo cobrado en la
    // puerta no entraba a la caja y ya no se podía volver a rendir.
    //
    // Ahora todo pasa con la ruta tomada, igual que al marcar una parada, y la
    // ruta se guarda cerrada recién al final, en la misma transacción: si algo
    // falla, la ruta sigue abierta y el cierre se puede repetir. Repetirlo no
    // mete nada dos veces: cada cobro lleva la clave de su parada, lo suelto la
    // referencia de su medio, lo que vuelve al depósito la suya, y la guía que
    // ya se anuló se salta. Con la ruta tomada, nadie marca una entrega en el
    // medio de la rendición.
    const rendicion = await this.rutas.conCandado(UniqueEntityId.desde(id), async (ruta) => {
      if (ruta.estado === 'cerrada') throw new RutaCerradaException();
      const porMedio = [...ruta.cobradoPorMedio()].map(([medioPago, monto]) => ({
        medioPago,
        monto,
      }));

      await this.devolverLoQueVolvio(ruta, id, aMerma);

      // Desde C1 se rinde siempre que haya cobros: cada medio va a la cuenta
      // que le corresponde (la resuelve tesorería), y `cuentaId` queda como
      // override explícito para quien lo mande.
      if (porMedio.some((m) => m.monto > 0)) {
        await this.rendirLaPlata(ruta, id, cuentaId, porMedio);
      }

      // Recién con la plata adentro, la ruta queda cerrada.
      ruta.cerrar();
      return {
        entregadas: ruta.paradas.filter((p) => p.estado === 'entregada').length,
        rechazos: ruta.paradas.filter((p) => p.estado === 'rechazo').length,
        noEstaba: ruta.paradas.filter((p) => p.estado === 'no_estaba').length,
        cobradoPorMedio: porMedio,
        total: porMedio.reduce((suma, m) => suma + m.monto, 0),
        envasesEnLaCalle: ruta.envasesEnLaCalle,
      };
    });
    if (rendicion === null) {
      throw new RutaNoEncontradaException(id);
    }
    return rendicion;
  }

  /**
   * LO QUE VOLVIÓ EN EL CAMIÓN, de vuelta al depósito.
   *
   * Solo en `con_guia`: ahí la mercadería SALIÓ con la guía al cargar, así que
   * lo que no se entregó hay que reponerlo o el sistema seguiría diciendo que
   * está en la calle. En `al_entregar` nunca salió, y no hay nada que hacer.
   * Lo que todavía estaba por entregar cuenta como que volvió: el camión
   * volvió con eso.
   */
  private async devolverLoQueVolvio(ruta: RutaReparto, rutaId: string, aMerma: boolean): Promise<void> {
    if (this.guias === undefined || (await this.circuito?.actual()) !== 'con_guia') return;
    for (const parada of ruta.paradas) {
      if (parada.estado !== 'entregada') {
        // No entregó nada: vuelve el pedido entero, anulando su guía.
        await this.guias.devolver(parada.pedidoId.toString());
        continue;
      }
      // Entregó, pero el cliente se quedó con menos: vuelve solo la
      // diferencia.
      if (parada.devoluciones.length === 0) continue;
      await this.guias.devolverParcial({
        devoluciones: parada.devoluciones,
        referencia: `ruta:${rutaId}:${parada.pedidoId.toString()}`,
        aMerma,
      });
    }
  }

  /**
   * La plata cobrada en la calle entra a la caja.
   *
   * CADA COBRO CONTRA SU VENTA cuando la parada tiene una: así la venta queda
   * pagada y la deuda del cliente no queda inflada con algo que ya pagó en la
   * puerta. Lo que no tiene venta detrás —el circuito con guía, donde se
   * factura después— entra como movimiento de caja, que es lo único honesto que
   * se puede decir de esa plata todavía.
   *
   * LO QUE NO SE PUDO IMPUTAR TAMBIÉN ENTRA (28-11-2026). Si el repartidor
   * cobró más que la boleta (una promo que la dejó más barata, un dedazo), a
   * la venta se le imputa lo que vale y el resto entra suelto con su medio: la
   * plata está en el camión, y rechazarla dejaba la ruta sin poder cerrarse.
   * Si fue un dedazo, el arqueo lo muestra como faltante, con nombre.
   */
  private async rendirLaPlata(
    ruta: RutaReparto,
    rutaId: string,
    cuentaId: string | null,
    porMedio: Array<{ medioPago: string; monto: number }>,
  ): Promise<void> {
    const sueltos = new Map<string, number>(porMedio.map((m) => [m.medioPago, m.monto]));

    if (this.pedidos !== undefined && this.documentos !== undefined) {
      for (const parada of ruta.paradas) {
        if (parada.cobrado === null || parada.medioPago === null) continue;
        const pedido = await this.pedidos.buscarPorId(parada.pedidoId);
        if (pedido === null || pedido.documentoId === null) continue;
        const { imputado } = await this.documentos.registrarCobro({
          ventaId: pedido.documentoId.toString(),
          clienteId: pedido.clienteId.toString(),
          monto: parada.cobrado,
          medioPago: parada.medioPago,
          cuentaId: cuentaId ?? undefined,
          // El reintento del cierre recupera este cobro en vez de hacer otro.
          clave: claveDelCobroDeLaParada(rutaId, parada.pedidoId.toString()),
        });
        // Lo que se imputó ya acreditó la caja por su propio camino: descontarlo
        // de lo suelto evita que entre dos veces.
        sueltos.set(parada.medioPago, (sueltos.get(parada.medioPago) ?? 0) - imputado);
      }
    }

    if (this.caja === undefined) return;
    for (const [medioPago, monto] of sueltos) {
      if (monto <= 0) continue;
      await this.caja.registrar({
        cuentaId: cuentaId ?? undefined,
        delta: monto,
        concepto: `Rendición de ${ruta.nombre}`,
        medioPago,
        // Reintentar el cierre no mete la plata dos veces.
        referenciaId: `ruta:${rutaId}:${medioPago}`,
      });
    }
  }
}
