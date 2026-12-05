import { Injectable } from '@nestjs/common';
import { UsuarioRepository } from '@modules/identidad/domain/repositories/usuario.repository';
import { RepartidoresPort, RepartidorPosible } from '../../application/ports/repartidores.port';

/** Cumple `RepartidoresPort` con los usuarios activos del negocio. */
@Injectable()
export class IdentidadRepartidoresAdapter implements RepartidoresPort {
  constructor(private readonly usuarios: UsuarioRepository) {}

  async activos(): Promise<RepartidorPosible[]> {
    const usuarios = await this.usuarios.listar();
    return usuarios
      .filter((u) => u.activo)
      .map((u) => ({ id: u.id.toString(), nombre: u.nombre }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  }
}
