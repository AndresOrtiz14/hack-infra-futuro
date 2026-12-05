import { FacturaCompraRepository } from '../../domain/repositories/factura-compra.repository';
import { FacturaCompraListItem, mapFacturaCompraListItem } from './factura-compra-list-item';

/** Cuentas por pagar: facturas aún en estado pendiente. */
export class ListarFacturasPendientesUseCase {
  constructor(private readonly facturas: FacturaCompraRepository) {}

  async execute(): Promise<FacturaCompraListItem[]> {
    const pendientes = await this.facturas.listarPendientes();
    return pendientes.map(mapFacturaCompraListItem);
  }
}
