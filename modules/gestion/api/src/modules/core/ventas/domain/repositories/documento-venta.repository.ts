import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DocumentoVenta } from '../entities/documento-venta';

export abstract class DocumentoVentaRepository<T extends DocumentoVenta<any>> {
  abstract guardar(documento: T): Promise<void>;
  abstract buscarPorId(id: UniqueEntityId): Promise<T | null>;
}
