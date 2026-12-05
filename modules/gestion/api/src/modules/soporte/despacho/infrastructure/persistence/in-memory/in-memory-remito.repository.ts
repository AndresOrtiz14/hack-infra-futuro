import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { Remito } from '../../../domain/entities/remito.entity';
import { RemitoRepository } from '../../../domain/repositories/remito.repository';

/**
 * Implementación en memoria de `RemitoRepository`. `proximoNumero` entrega el
 * siguiente correlativo de emisión; el adaptador real debe hacerlo atómico.
 */
export class InMemoryRemitoRepository
  extends InMemoryRepository<Remito>
  implements RemitoRepository
{
  async pendientesDeFacturar(): Promise<Remito[]> {
    return this.todos().filter((r) => r.estado.esEmitido());
  }

  delPeriodo(desde: Date, hasta: Date): Promise<Remito[]> {
    return Promise.resolve(
      this.todos()
        .filter((r) => !r.estado.esBorrador() && r.fecha >= desde && r.fecha <= hasta)
        .sort((a, b) => b.fecha.getTime() - a.fecha.getTime() || (b.numero ?? 0) - (a.numero ?? 0)),
    );
  }

  async proximoNumero(): Promise<number> {
    const maximo = this.todos().reduce((max, r) => (r.numero != null && r.numero > max ? r.numero : max), 0);
    return maximo + 1;
  }
}
