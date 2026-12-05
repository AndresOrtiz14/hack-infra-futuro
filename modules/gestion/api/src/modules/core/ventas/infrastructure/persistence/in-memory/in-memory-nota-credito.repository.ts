import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { NotaCredito } from '../../../domain/entities/nota-credito.entity';
import { NotaCreditoRepository } from '../../../domain/repositories/nota-credito.repository';

/**
 * Implementación en memoria de `NotaCreditoRepository`. `totalAcreditadoPara`
 * suma las NC de una venta que ya devolvieron (`yaDevolvio`, también la
 * rechazada): el dominio lo usa para no acreditar más que el total de la venta (RN-12).
 */
export class InMemoryNotaCreditoRepository
  extends InMemoryRepository<NotaCredito>
  implements NotaCreditoRepository
{
  async listar(comprobanteId?: UniqueEntityId): Promise<NotaCredito[]> {
    if (!comprobanteId) return [...this.todos()];
    return this.todos().filter((nc) => nc.comprobanteId.equals(comprobanteId));
  }

  async totalAcreditadoPara(comprobanteId: UniqueEntityId): Promise<Money> {
    return this.todos()
      .filter(
        (nc) => nc.comprobanteId.equals(comprobanteId) && nc.yaDevolvio(),
      )
      .reduce((acc, nc) => acc.sumar(nc.totales().total), Money.cero());
  }

  async proximoCorrelativo(): Promise<number> {
    const maximo = this.todos().reduce((max, nc) => (nc.correlativo != null && nc.correlativo > max ? nc.correlativo : max), 0);
    return maximo + 1;
  }

  /**
   * En memoria no hay concurrencia real que romper (un solo proceso, sin
   * `await` entre leer y escribir el Map) — se implementa igual para cumplir
   * el puerto con el mismo camino que producción, incluida la relectura de
   * P5: la nota ya emitida se devuelve como está, sin tomar otro correlativo.
   */
  async emitirConTope(
    comprobanteId: UniqueEntityId,
    notaId: UniqueEntityId,
    emitir: (yaAcreditado: Money, proximoCorrelativo: number) => NotaCredito,
  ): Promise<NotaCredito> {
    const guardada = await this.buscarPorId(notaId);
    if (guardada !== null && guardada.correlativo !== null) {
      return guardada;
    }
    const yaAcreditado = await this.totalAcreditadoPara(comprobanteId);
    const proximoCorrelativo = await this.proximoCorrelativo();
    const nota = emitir(yaAcreditado, proximoCorrelativo);
    await this.guardar(nota);
    return nota;
  }
}
