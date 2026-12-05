import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { FacturaCompraRepository } from '../../domain/repositories/factura-compra.repository';
import { FacturaCompraNoEncontradaException } from '../../compras.exceptions';

export interface AnularFacturaCompraInput {
  facturaId: string;
}

export class AnularFacturaCompraUseCase {
  constructor(
    private readonly facturas: FacturaCompraRepository,
    private readonly publisher: EventPublisher
  ) {}

  async execute(input: AnularFacturaCompraInput): Promise<void> {
    // Con la factura tomada: un abono que entra mientras se anula no se pierde,
    // y la regla de "con abonos no se anula" mira lo que de verdad hay.
    const hecho = await this.facturas.modificarConCandado(UniqueEntityId.desde(input.facturaId), (factura) =>
      factura.anular(), // RN-11: lanza si no está pendiente
    );
    if (hecho === null) {
      throw new FacturaCompraNoEncontradaException(input.facturaId);
    }
    await this.publisher.publish(hecho.factura.pullDomainEvents());
  }
}
