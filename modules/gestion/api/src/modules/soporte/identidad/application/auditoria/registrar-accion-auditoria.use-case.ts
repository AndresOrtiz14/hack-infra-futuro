import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { OrigenAuditoria, RegistroAuditoria } from '../../domain/entities/registro-auditoria.entity';
import { AccionAuditoria } from '../../domain/value-objects/accion-auditoria.vo';
import { RegistroAuditoriaRepository } from '../../domain/repositories/registro-auditoria.repository';
import { UsuarioRepository } from '../../domain/repositories/usuario.repository';

export interface RegistrarAccionAuditoriaInput {
  /** Clave de acción: 'crear', 'editar', 'anular', 'eliminar', etc. */
  accion: string;
  entidad: string;
  usuarioId?: string | null;
  /**
   * Cómo mostrar a quien no es una persona del negocio ("SII"). Si viene, manda
   * sobre el nombre que se buscaría por `usuarioId`.
   */
  usuarioNombre?: string | null;
  objetoId?: string | null;
  detalle?: string;
  que?: string | null;
  sucursalId?: string | null;
  datos?: Record<string, unknown> | null;
  origen?: OrigenAuditoria | null;
  claveUnica?: string | null;
  /** Cuándo pasó. Por defecto, ahora. El suscriptor de eventos pasa el del evento. */
  occurredOn?: Date;
}

export interface RegistrarAccionAuditoriaOutput {
  id: string;
}

/**
 * Deja constancia de una acción en el negocio (auditoría propia, no la fiscal
 * del SII). Lo llaman solo el servidor: el interceptor de `@Auditar` y el
 * suscriptor de eventos. Nunca un endpoint que reciba el texto del cliente.
 *
 * EL NOMBRE SE COPIA AL ESCRIBIR, no se busca al leer: la bitácora tiene que
 * seguir diciendo "María P." aunque mañana a María le corrijan el nombre o la
 * desactiven. Lo que pasó, pasó con el nombre de ese momento.
 */
export class RegistrarAccionAuditoriaUseCase {
  constructor(
    private readonly registros: RegistroAuditoriaRepository,
    private readonly usuarios: UsuarioRepository,
  ) {}

  async execute(input: RegistrarAccionAuditoriaInput): Promise<RegistrarAccionAuditoriaOutput> {
    const usuarioId = input.usuarioId ? UniqueEntityId.desde(input.usuarioId) : null;
    const usuarioNombre = input.usuarioNombre ?? (usuarioId ? await this.nombreDe(usuarioId) : null);
    const registro = RegistroAuditoria.crear({
      accion: AccionAuditoria.desdeClave(input.accion),
      entidad: input.entidad,
      usuarioId,
      usuarioNombre,
      objetoId: input.objetoId ?? null,
      detalle: input.detalle,
      que: input.que ?? null,
      sucursalId: input.sucursalId ?? null,
      datos: input.datos ?? null,
      origen: input.origen ?? null,
      claveUnica: input.claveUnica ?? null,
      occurredOn: input.occurredOn,
    });
    await this.registros.guardar(registro);
    return { id: registro.id.toString() };
  }

  /** El nombre con que se la conoce en el negocio; si no tiene, su usuario. */
  private async nombreDe(id: UniqueEntityId): Promise<string | null> {
    const usuario = await this.usuarios.buscarPorId(id);
    if (!usuario) return null;
    return usuario.nombre.trim() || usuario.username.valor;
  }
}
