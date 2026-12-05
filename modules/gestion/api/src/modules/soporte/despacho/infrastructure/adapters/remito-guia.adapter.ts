import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { GuiaDePedidoPort } from '../../application/ports/guia-de-pedido.port';
import { CrearRemitoBorradorUseCase } from '../../application/crear-remito-borrador.use-case';
import { EmitirRemitoUseCase } from '../../application/emitir-remito.use-case';
import { AnularRemitoUseCase } from '../../application/anular-remito.use-case';
import { RegistrarEntradaStockUseCase } from '@modules/inventario/application/registrar-entrada-stock.use-case';
import { RegistrarSalidaStockUseCase } from '@modules/inventario/application/registrar-salida-stock.use-case';
import { PedidoRepository } from '../../domain/repositories/pedido.repository';
import { RemitoNoAnulableException } from '../../despacho.exceptions';

/**
 * Cumple `GuiaDePedidoPort` con los remitos de este mismo módulo.
 *
 * La guía queda atada al pedido por su `documentoId`, que es lo que después
 * permite anularla cuando la mercadería vuelve rechazada en el camión.
 */
@Injectable()
export class RemitoGuiaAdapter implements GuiaDePedidoPort {
  constructor(
    private readonly crearBorrador: CrearRemitoBorradorUseCase,
    private readonly emitir: EmitirRemitoUseCase,
    private readonly anular: AnularRemitoUseCase,
    private readonly entrada: RegistrarEntradaStockUseCase,
    private readonly salida: RegistrarSalidaStockUseCase,
    private readonly pedidos: PedidoRepository,
  ) {}

  async despachar(pedidoId: string): Promise<void> {
    const pedido = await this.pedidos.buscarPorId(UniqueEntityId.desde(pedidoId));
    // Ya despachado o vacío: cargar el camión dos veces no puede sacar la
    // mercadería dos veces del depósito.
    if (pedido === null || pedido.documentoId !== null || pedido.items.length === 0) return;
    // El anulado no sale en el camión: sin esto se le emitía la guía igual.
    if (pedido.estado === 'anulado') return;

    const { id } = await this.crearBorrador.execute({
      clienteId: pedido.clienteId.toString(),
      fecha: new Date(),
      items: pedido.items.map((i) => ({
        productoId: i.productoId?.toString() ?? null,
        descripcion: i.descripcion,
        cantidad: i.cantidad,
        precioUnitario: i.precioUnitario?.pesos ?? null,
      })),
    });
    await this.emitir.execute({ remitoId: id });
    pedido.entregar(UniqueEntityId.desde(id));
    await this.pedidos.guardar(pedido);
  }

  async devolver(pedidoId: string): Promise<void> {
    const pedido = await this.pedidos.buscarPorId(UniqueEntityId.desde(pedidoId));
    if (pedido === null || pedido.documentoId === null) return;
    // Anular la guía repone el stock por su propio camino (el handler de
    // `remito.anulado` en inventario), que es el mismo que usa la anulación
    // manual. No hay una segunda versión de esa regla.
    try {
      await this.anular.execute({ remitoId: pedido.documentoId.toString() });
    } catch (error) {
      // YA ANULADA O YA FACTURADA (S44): la anuló un cierre anterior que se
      // cortó, o en la oficina la facturaron antes de que volviera el camión.
      // El cierre de la ruta no se traba por eso: la anulada ya repuso el
      // stock, y la facturada se corrige con una nota de crédito.
      if (error instanceof RemitoNoAnulableException) return;
      throw error;
    }
  }

  async devolverParcial(input: {
    devoluciones: Array<{ productoId: string; cantidad: number }>;
    referencia: string;
    aMerma: boolean;
  }): Promise<void> {
    for (const devolucion of input.devoluciones) {
      if (devolucion.cantidad <= 0) continue;
      // Vuelve al depósito: la guía lo había sacado y de verdad volvió.
      await this.entrada.execute({
        productoId: devolucion.productoId,
        cantidad: devolucion.cantidad,
        motivo: 'anulacion_remito',
        referenciaId: `${input.referencia}:vuelve:${devolucion.productoId}`,
      });
      if (!input.aMerma) continue;
      // Y sale como PÉRDIDA. Los dos movimientos y no ninguno: el stock queda
      // igual, pero "cuánto tiré este mes" —que es el número por el que existe
      // la merma— cuenta este pan, y el kardex explica dónde fue a parar.
      await this.salida.execute({
        productoId: devolucion.productoId,
        cantidad: devolucion.cantidad,
        motivo: 'merma',
        referenciaId: `${input.referencia}:merma:${devolucion.productoId}`,
      });
    }
  }
}
