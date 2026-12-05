import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { AvisoDeFolios } from '../../../domain/entities/aviso-de-folios.entity';
import { AvisoDeFoliosRepository } from '../../../domain/repositories/aviso-de-folios.repository';

/** Implementación en memoria de `AvisoDeFoliosRepository`, para los tests. */
export class InMemoryAvisoDeFoliosRepository
  extends InMemoryRepository<AvisoDeFolios>
  implements AvisoDeFoliosRepository
{
  buscar(tipoDte: number): Promise<AvisoDeFolios | null> {
    return Promise.resolve(this.todos().find((aviso) => aviso.tipoDte === tipoDte) ?? null);
  }
}
