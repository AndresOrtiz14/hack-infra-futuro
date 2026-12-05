import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { NotaDebito } from '../../../domain/entities/nota-debito.entity';
import { NotaDebitoRepository } from '../../../domain/repositories/nota-debito.repository';

/** Implementación en memoria de `NotaDebitoRepository`. */
export class InMemoryNotaDebitoRepository
  extends InMemoryRepository<NotaDebito>
  implements NotaDebitoRepository
{
  async listar(comprobanteId?: UniqueEntityId): Promise<NotaDebito[]> {
    if (!comprobanteId) return [...this.todos()];
    return this.todos().filter((nd) => nd.comprobanteId.equals(comprobanteId));
  }

  async proximoCorrelativo(): Promise<number> {
    const maximo = this.todos().reduce((max, nd) => (nd.correlativo != null && nd.correlativo > max ? nd.correlativo : max), 0);
    return maximo + 1;
  }

  /**
   * En memoria no hay concurrencia real que romper — mismo contrato que el
   * adapter TypeORM (Track P2), incluida la relectura de P5: la nota ya
   * emitida se devuelve como está, sin tomar otro correlativo.
   */
  async emitirContraComprobante(
    comprobanteId: UniqueEntityId,
    notaId: UniqueEntityId,
    emitir: (proximoCorrelativo: number) => NotaDebito,
  ): Promise<NotaDebito> {
    const guardada = await this.buscarPorId(notaId);
    if (guardada !== null && guardada.correlativo !== null) {
      return guardada;
    }
    const proximoCorrelativo = await this.proximoCorrelativo();
    const nota = emitir(proximoCorrelativo);
    await this.guardar(nota);
    return nota;
  }
}
