import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Usuario } from '../../../domain/entities/usuario.entity';
import { NombreUsuario } from '../../../domain/value-objects/nombre-usuario.vo';
import {
  UsuarioEnUnNegocio,
  UsuarioRepository,
} from '../../../domain/repositories/usuario.repository';

/**
 * Implementación en memoria de `UsuarioRepository`. `contarAdminsActivos`
 * alimenta la regla del "último admin": el dominio la usa para no quedarse sin
 * administradores al desactivar o degradar.
 */
export class InMemoryUsuarioRepository
  extends InMemoryRepository<Usuario>
  implements UsuarioRepository
{
  async buscarPorUsername(username: NombreUsuario): Promise<Usuario | null> {
    return this.todos().find((u) => u.username.valor === username.valor) ?? null;
  }

  async listar(): Promise<Usuario[]> {
    return this.todos();
  }

  confirmarCorreoSiSigueSiendo(id: UniqueEntityId, correo: string, ahora: Date): Promise<boolean> {
    const usuario = this.todos().find((u) => u.id.equals(id));
    if (usuario === undefined || usuario.email?.valor !== correo || usuario.emailVerificadoEl !== null) {
      return Promise.resolve(false);
    }
    usuario.confirmarCorreo(ahora);
    return Promise.resolve(true);
  }

  async contarAdminsActivos(): Promise<number> {
    return this.todos().filter((u) => u.esAdmin && u.activo).length;
  }

  async contarActivos(): Promise<number> {
    return this.todos().filter((u) => u.activo).length;
  }

  async contarActivosEnLocal(sucursalId: string): Promise<number> {
    return this.todos().filter((u) => u.activo && u.locales.includes(sucursalId)).length;
  }

  /** Cruza todos los negocios a propósito. Ver el contrato: RN-24. */
  async buscarActivosPorEmailEnTodosLosNegocios(email: string): Promise<UsuarioEnUnNegocio[]> {
    const buscado = email.trim().toLowerCase();
    return this.todosLosNegocios()
      .filter(({ valor }) => valor.activo && valor.email?.valor === buscado)
      .map(({ tenantId, valor }) => ({
        tenantId,
        usuarioId: valor.id.toString(),
        credencialesCambiadasEl: valor.credencialesCambiadasEl,
      }))
      .sort((a, b) => a.tenantId.localeCompare(b.tenantId));
  }
}
