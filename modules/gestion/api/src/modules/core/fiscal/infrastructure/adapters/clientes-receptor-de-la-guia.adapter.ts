import { Injectable } from '@nestjs/common';
import { ConsultarDatosFiscalesClienteUseCase } from '@modules/clientes/application/consultar-datos-fiscales-cliente.use-case';
import { DatosTributariosIncompletosException } from '@modules/clientes/clientes.exceptions';
import { ReceptorDte } from '../../domain/datos-dte-origen';
import { ReceptorDeLaGuiaPort } from '../../domain/ports/receptor-de-la-guia.port';

/** Cumple `ReceptorDeLaGuiaPort` con la ficha del cliente. */
@Injectable()
export class ClientesReceptorDeLaGuiaAdapter implements ReceptorDeLaGuiaPort {
  constructor(private readonly consultar: ConsultarDatosFiscalesClienteUseCase) {}

  async delCliente(clienteId: string): Promise<ReceptorDte | null> {
    try {
      const datos = await this.consultar.execute(clienteId);
      if (datos === null || !datos.rut) return null;
      return { ...datos, rut: datos.rut };
    } catch (error) {
      // Sin los datos para recibir un documento: la guía sale interna.
      if (error instanceof DatosTributariosIncompletosException) return null;
      throw error;
    }
  }
}
