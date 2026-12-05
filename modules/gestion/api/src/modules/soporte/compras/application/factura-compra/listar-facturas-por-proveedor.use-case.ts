import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { FacturaCompraRepository } from '../../domain/repositories/factura-compra.repository';
import { FacturaCompraListItem, mapFacturaCompraListItem } from './factura-compra-list-item';

export interface ListarFacturasPorProveedorInput {
  proveedorId: string;
}

export class ListarFacturasPorProveedorUseCase {
  constructor(private readonly facturas: FacturaCompraRepository) {}

  async execute(input: ListarFacturasPorProveedorInput): Promise<FacturaCompraListItem[]> {
    const facturas = await this.facturas.listarPorProveedor(UniqueEntityId.desde(input.proveedorId));
    return facturas.map(mapFacturaCompraListItem);
  }
}
