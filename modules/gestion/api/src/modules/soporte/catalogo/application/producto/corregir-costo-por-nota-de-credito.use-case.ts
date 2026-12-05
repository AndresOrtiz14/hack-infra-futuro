import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '../../domain/repositories/producto.repository';

/**
 * La nota de crédito del proveedor baja el costo del producto (ver
 * `Producto.corregirCostoPorNotaDeCredito`). Lo dispara inventario, que es el
 * que conoce el saldo. Bajo el mismo candado y la misma marca de idempotencia
 * que la ponderación por compra: la reentrega del evento no corrige dos veces.
 */
export class CorregirCostoPorNotaDeCreditoUseCase {
  constructor(private readonly productos: ProductoRepository) {}

  async execute(input: {
    productoId: string;
    saldoAntes: number;
    unidadesQueSalen: number;
    netoDevuelto: number;
    /** Sin devolución: cuántas unidades de este producto traía la factura que corrige. */
    unidadesDeLaFactura?: number | null;
    referenciaId: string;
  }): Promise<void> {
    await this.productos.aplicarCostoDeCompraAtomico(
      UniqueEntityId.desde(input.productoId),
      input.referenciaId,
      (producto) =>
        producto.corregirCostoPorNotaDeCredito({
          saldoAntes: input.saldoAntes,
          unidadesQueSalen: input.unidadesQueSalen,
          netoDevuelto: input.netoDevuelto,
          unidadesDeLaFactura: input.unidadesDeLaFactura ?? null,
        }),
      'nota_credito',
    );
  }
}
