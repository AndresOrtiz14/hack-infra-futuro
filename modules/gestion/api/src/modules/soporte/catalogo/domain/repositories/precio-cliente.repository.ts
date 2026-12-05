import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { PrecioCliente } from '../entities/precio-cliente.entity';

/**
 * Puerto de los overrides de precio por cliente. La implementación garantiza
 * a lo más un override por par (producto, cliente) (RN-11).
 */
export abstract class PrecioClienteRepository {
  abstract guardar(precioCliente: PrecioCliente): Promise<void>;
  abstract precioPara(
    productoId: UniqueEntityId,
    clienteId: UniqueEntityId,
  ): Promise<PrecioCliente | null>;
  abstract eliminarPara(productoId: UniqueEntityId, clienteId: UniqueEntityId): Promise<void>;
  /**
   * Todos los precios especiales de un cliente.
   *
   * Existe para que haya PANTALLA: fijar y quitar ya se podían, pero sin poder
   * ver la lista, el que se los puso no tenía forma de acordarse de a quién le
   * hizo qué precio, y eso es media negociación de la distribuidora.
   */
  abstract listarDeCliente(clienteId: UniqueEntityId): Promise<PrecioCliente[]>;
}
