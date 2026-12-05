import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ComprobanteVentaRepository } from '@modules/ventas/domain/repositories/comprobante-venta.repository';
import { VentaQueFactura, VentaQueFacturaPort } from '../../application/ports/venta-que-factura.port';

/**
 * Cumple `VentaQueFacturaPort` con el repositorio de ventas, que ya filtra por
 * el negocio de la sesión: una venta de otro negocio no aparece.
 */
@Injectable()
export class VentasQueFacturaAdapter implements VentaQueFacturaPort {
  constructor(private readonly ventas: ComprobanteVentaRepository) {}

  async buscar(ventaId: string): Promise<VentaQueFactura | null> {
    const venta = await this.ventas.buscarPorId(UniqueEntityId.desde(ventaId));
    if (venta === null) return null;
    return {
      remitoOrigenId: venta.remitoOrigenId?.toString() ?? null,
      clienteId: venta.clienteId.toString(),
      estado: venta.estado.codigo,
    };
  }
}
