import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { MovimientoStockRepository } from '@modules/inventario/domain/repositories/movimiento-stock.repository';
import { HistorialDeProduccionPort } from '../../application/ports/historial-de-produccion.port';

/** Cumple `HistorialDeProduccionPort` leyendo el kardex. */
@Injectable()
export class InventarioProduccionAdapter implements HistorialDeProduccionPort {
  constructor(private readonly movimientos: MovimientoStockRepository) {}

  async losQueYaProdujeron(productoIds: string[]): Promise<Set<string>> {
    const produjeron = new Set<string>();
    for (const id of productoIds) {
      const historial = await this.movimientos.listarPorProducto(UniqueEntityId.desde(id));
      if (historial.some((m) => m.motivo.codigo === 'produccion')) produjeron.add(id);
    }
    return produjeron;
  }
}
