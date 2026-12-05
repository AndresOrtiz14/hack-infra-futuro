import { Injectable } from '@nestjs/common';
import { Email } from '@shared/domain/value-objects/email.vo';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { ClienteRepository } from '@modules/clientes/domain/repositories/cliente.repository';
import { CorreoDelReceptorPort, CorreosDelReceptor } from '../../domain/ports/correo-del-receptor.port';

/** Cumple `CorreoDelReceptorPort` con la ficha de clientes, buscando por el RUT del documento. */
@Injectable()
export class ClientesCorreoDelReceptorAdapter implements CorreoDelReceptorPort {
  constructor(private readonly clientes: ClienteRepository) {}

  async buscar(rut: string): Promise<CorreosDelReceptor | null> {
    const cliente = await this.clientes.buscarPorRut(Rut.crear(rut));
    if (cliente === null) return null;
    return {
      intercambio: cliente.correoIntercambio?.valor ?? null,
      contacto: cliente.datosContacto.email?.valor ?? null,
    };
  }

  async guardarIntercambio(rut: string, correo: string): Promise<boolean> {
    const cliente = await this.clientes.buscarPorRut(Rut.crear(rut));
    if (cliente === null) return false;
    cliente.corregir({ correoIntercambio: Email.crear(correo) });
    await this.clientes.guardar(cliente);
    return true;
  }
}
