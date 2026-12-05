import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Cobro } from '../../../domain/entities/cobro.entity';
import { CobroRepository } from '../../../domain/repositories/cobro.repository';

/** Implementación en memoria de `CobroRepository`. */
export class InMemoryCobroRepository extends InMemoryRepository<Cobro> implements CobroRepository {
  /** clave de idempotencia → id del cobro que la reclamó primero. */
  private readonly claves = new Map<string, string>();

  async listar(): Promise<Cobro[]> {
    return this.todos();
  }

  async listarPorCliente(clienteId: UniqueEntityId): Promise<Cobro[]> {
    return this.todos().filter((c) => c.clienteId.equals(clienteId));
  }

  /**
   * Mismo contrato que el adapter real: la clave repetida devuelve el cobro
   * que ya estaba en vez de guardar otro. En memoria no hay carrera que
   * cerrar (eso lo prueba el e2e contra el índice único de Postgres); acá se
   * prueba la SEMÁNTICA del reintento.
   */
  async guardarNuevoConClave(cobro: Cobro, claveIdempotencia: string): Promise<Cobro> {
    const existente = await this.buscarPorClave(claveIdempotencia);
    if (existente !== null) {
      return existente;
    }
    this.claves.set(claveIdempotencia, cobro.id.toString());
    await this.guardar(cobro);
    return cobro;
  }

  async buscarPorClave(claveIdempotencia: string): Promise<Cobro | null> {
    const idExistente = this.claves.get(claveIdempotencia);
    if (idExistente === undefined) {
      return null;
    }
    return this.buscarPorId(UniqueEntityId.desde(idExistente));
  }
}
