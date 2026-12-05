import { Rut } from '@shared/domain/value-objects/rut.vo';
import { ClienteRepository } from '../domain/repositories/cliente.repository';

export interface ResolverContraparteInput {
  /** RUT del cliente identificado; si no viene, se resuelve al Consumidor Final. */
  rut?: string | null;
}

export interface ContraparteDTO {
  id: string;
  nombre: string;
  esConsumidorFinal: boolean;
}

/**
 * Resuelve la contraparte de una venta para el módulo de ventas: si hay RUT y
 * existe el cliente, lo devuelve; si no, cae al Consumidor Final (boleta de
 * mostrador). Devuelve null solo si no hay RUT y el tenant aún no fue sembrado.
 */
export class ResolverContraparteUseCase {
  constructor(private readonly clientes: ClienteRepository) {}

  async execute(input: ResolverContraparteInput = {}): Promise<ContraparteDTO | null> {
    if (input.rut) {
      const cliente = await this.clientes.buscarPorRut(Rut.crear(input.rut));
      if (cliente != null) {
        return this.dto(cliente.id.toString(), cliente.nombre, cliente.esConsumidorFinal);
      }
    }
    const consumidorFinal = await this.clientes.buscarConsumidorFinal();
    return consumidorFinal
      ? this.dto(consumidorFinal.id.toString(), consumidorFinal.nombre, true)
      : null;
  }

  private dto(id: string, nombre: string, esConsumidorFinal: boolean): ContraparteDTO {
    return { id, nombre, esConsumidorFinal };
  }
}
