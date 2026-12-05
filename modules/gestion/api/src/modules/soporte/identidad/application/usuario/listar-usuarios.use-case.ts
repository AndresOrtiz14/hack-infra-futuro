import { UsuarioRepository } from '../../domain/repositories/usuario.repository';

export interface UsuarioResumen {
  id: string;
  username: string;
  nombre: string;
  /** Su porcentaje de comisión sobre lo cobrado. `null` = no gana comisión. */
  comisionPorcentaje: number | null;
  email: string | null;
  esAdmin: boolean;
  /** Quien creó el negocio: su clave, su rol y su correo los cambia solo él. */
  esDueno: boolean;
  activo: boolean;
  modulosPermitidos: string[];
  /** En qué local trabaja. `null` = todos (el admin, y los usuarios de antes de las sucursales). */
  sucursalId: string | null;
  /** Los otros locales donde también trabaja (24-10-2026). Vacío casi siempre. */
  otrosLocales: string[];
}

/**
 * Lista los usuarios del tenant para su administración. Nunca proyecta el
 * `passwordHash` (ver el doc-comment de `UsuarioController`): el shape de
 * salida es el mismo criterio de "solo lo seguro" que ya usan las demás
 * respuestas del módulo.
 */
export class ListarUsuariosUseCase {
  constructor(private readonly usuarios: UsuarioRepository) {}

  async execute(): Promise<UsuarioResumen[]> {
    const usuarios = await this.usuarios.listar();
    return usuarios.map((u) => ({
      id: u.id.toString(),
      username: u.username.valor,
      nombre: u.nombre,
      comisionPorcentaje: u.comisionPorcentaje,
      email: u.email?.valor ?? null,
      esAdmin: u.esAdmin,
      esDueno: u.esDueno,
      activo: u.activo,
      modulosPermitidos: u.modulosPermitidos.map((m) => m.clave),
      sucursalId: u.sucursalId,
      otrosLocales: u.otrosLocales,
    }));
  }
}
