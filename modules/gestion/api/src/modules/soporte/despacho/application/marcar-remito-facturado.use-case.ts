import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { RemitoRepository } from '../domain/repositories/remito.repository';
import {
  RemitoNoEncontradoException,
  RemitoNoFacturableException,
  VentaNoFacturaLaGuiaException,
} from '../despacho.exceptions';
import { VentaQueFacturaPort } from './ports/venta-que-factura.port';

export interface MarcarRemitoFacturadoInput {
  remitoId: string;
  ventaId: string;
}

/** Los estados de una venta que de verdad salió: ni el borrador, ni la anulada, ni la que el SII rechazó. */
const VENTA_QUE_SALIO = new Set(['emitida', 'congelada']);

/**
 * Enlaza un remito emitido con la venta que lo factura (publica remito.facturado).
 *
 * SOLO CON LA VENTA REAL QUE LA NOMBRA (revisión del 28-11-2026, #57): la
 * venta tiene que existir en este negocio, decir que factura esta guía, ser
 * del mismo cliente y haber salido. Antes cualquier id servía, aunque no
 * existiera, y la guía quedaba facturada sin factura.
 */
export class MarcarRemitoFacturadoUseCase {
  constructor(
    private readonly remitos: RemitoRepository,
    private readonly publisher: EventPublisher,
    private readonly ventas: VentaQueFacturaPort,
  ) {}

  async execute(input: MarcarRemitoFacturadoInput): Promise<void> {
    const remito = await this.remitos.buscarPorId(UniqueEntityId.desde(input.remitoId));
    if (remito == null) {
      throw new RemitoNoEncontradoException(input.remitoId);
    }
    // Primero la guía: si ya no está por facturar, eso es lo que hay que decir.
    if (!remito.estado.esEmitido()) {
      throw new RemitoNoFacturableException(remito.id.toString(), remito.estado.codigo);
    }
    const venta = await this.ventas.buscar(input.ventaId);
    if (venta === null) {
      throw new VentaNoFacturaLaGuiaException('esa venta no existe en este negocio');
    }
    if (venta.remitoOrigenId !== remito.id.toString()) {
      throw new VentaNoFacturaLaGuiaException('esa venta no se hizo desde esta guía');
    }
    if (venta.clienteId !== remito.clienteId.toString()) {
      throw new VentaNoFacturaLaGuiaException('esa venta es de otro cliente');
    }
    if (!VENTA_QUE_SALIO.has(venta.estado)) {
      throw new VentaNoFacturaLaGuiaException('esa venta todavía no se emite, o está anulada o rechazada');
    }
    remito.marcarFacturado(UniqueEntityId.desde(input.ventaId));
    await this.remitos.guardar(remito);
    await this.publisher.publish(remito.pullDomainEvents());
  }
}
