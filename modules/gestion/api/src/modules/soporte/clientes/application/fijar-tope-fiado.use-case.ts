import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ClienteRepository } from '../domain/repositories/cliente.repository';
import { ClaveDeAdminIncorrectaException, ClienteNoEncontradoException } from '../clientes.exceptions';
import { ConfirmacionDeAdminPort } from './ports/confirmacion-de-admin.port';

export interface FijarTopeFiadoOutput {
  nombre: string;
  topeAnterior: number | null;
  topeNuevo: number | null;
}

/**
 * Hasta cuánto se le fía a este cliente.
 *
 * `null` saca el tope. `0` es distinto: es "a este no se le fía nada", que es
 * una decisión que el comerciante a veces quiere dejar tomada.
 *
 * Pide la clave de un administrador: el tope es lo único que frena una venta
 * a crédito, y subirlo (o sacarlo) era un toque para el mismo cajero que iba a
 * fiar. El cliente se busca primero, para que un id inventado no sirva para
 * adivinar claves. La bitácora la anota el endpoint, con el antes y el después.
 */
export class FijarTopeFiadoUseCase {
  constructor(
    private readonly clientes: ClienteRepository,
    private readonly identidad: ConfirmacionDeAdminPort,
  ) {}

  async execute(input: { id: string; tope: number | null; clave?: string }): Promise<FijarTopeFiadoOutput> {
    const cliente = await this.clientes.buscarPorId(UniqueEntityId.desde(input.id));
    if (cliente === null) {
      throw new ClienteNoEncontradoException(input.id);
    }
    if (!input.clave || !(await this.identidad.confirmar(input.clave))) {
      throw new ClaveDeAdminIncorrectaException();
    }
    const topeAnterior = cliente.topeFiado;
    cliente.fijarTopeFiado(input.tope);
    await this.clientes.guardar(cliente);
    return { nombre: cliente.nombre, topeAnterior, topeNuevo: cliente.topeFiado };
  }
}
