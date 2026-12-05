import { Injectable } from '@nestjs/common';
import { ClienteRepository } from '@modules/clientes/domain/repositories/cliente.repository';
import { ConsumidorFinalPort } from '../../application/ports/consumidor-final.port';

/** Cumple `ConsumidorFinalPort` con el repositorio de clientes (filtra por negocio). */
@Injectable()
export class ClientesConsumidorFinalAdapter implements ConsumidorFinalPort {
  constructor(private readonly clientes: ClienteRepository) {}

  async idDelNegocio(): Promise<string | null> {
    const consumidorFinal = await this.clientes.buscarConsumidorFinal();
    return consumidorFinal?.id.toString() ?? null;
  }
}
