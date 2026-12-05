import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantScopedStore } from '@shared/infrastructure/tenant-scoped-store';
import { PrecioCliente } from '../../../domain/entities/precio-cliente.entity';
import { PrecioClienteRepository } from '../../../domain/repositories/precio-cliente.repository';

/**
 * Implementación en memoria de `PrecioClienteRepository`. Se indexa por la
 * combinación (producto, cliente): a lo más un precio especial por par. El
 * almacenamiento está particionado por tenant (TenantScopedStore).
 */
export class InMemoryPrecioClienteRepository implements PrecioClienteRepository {
  private readonly _store = new TenantScopedStore<PrecioCliente>();

  private get store(): Map<string, PrecioCliente> {
    return this._store.current();
  }

  private clave(productoId: UniqueEntityId, clienteId: UniqueEntityId): string {
    return `${productoId.toString()}:${clienteId.toString()}`;
  }

  async guardar(precioCliente: PrecioCliente): Promise<void> {
    this.store.set(this.clave(precioCliente.productoId, precioCliente.clienteId), precioCliente);
  }

  async precioPara(
    productoId: UniqueEntityId,
    clienteId: UniqueEntityId,
  ): Promise<PrecioCliente | null> {
    return this.store.get(this.clave(productoId, clienteId)) ?? null;
  }

  async eliminarPara(productoId: UniqueEntityId, clienteId: UniqueEntityId): Promise<void> {
    this.store.delete(this.clave(productoId, clienteId));
  }

  async listarDeCliente(clienteId: UniqueEntityId): Promise<PrecioCliente[]> {
    return [...this.store.values()].filter((p) => p.clienteId.equals(clienteId));
  }
}
