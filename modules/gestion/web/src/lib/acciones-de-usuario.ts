/** Los botones que se ofrecen sobre un usuario, en orden. */
export type AccionDeUsuario = 'editar' | 'clave' | 'mi-clave' | 'rol' | 'permisos' | 'activar'

/**
 * QUÉ SE PUEDE HACER CON CADA USUARIO.
 *
 * - Editar y cambiar la clave, siempre: el único administrador es justo quien
 *   más lo necesita, porque arranca con la clave inicial del sistema.
 * - Cambiar el rol y desactivar, nunca sobre el último administrador activo:
 *   el dominio no deja al negocio sin administradores, así que ofrecerlo es
 *   ofrecer un error.
 * - Permisos, solo a quien no es administrador: el administrador ya ve todo.
 * - En la fila de uno mismo, la clave se cambia como "Mi clave" (pide la
 *   actual y deja la sesión de este equipo andando). El reseteo del
 *   administrador corta todas las sesiones de ese usuario, y usado sobre uno
 *   mismo lo sacaba del sistema en el acto.
 * - Al dueño (quien creó el negocio), los demás solo le corrigen el nombre:
 *   su clave, su rol y su estado los cambia solo él (19-10-2026). El servidor
 *   lo hace valer; acá no se ofrece lo que va a responder que no.
 */
export function accionesDeUsuario(
  usuario: { esAdmin: boolean; activo: boolean; esDueno?: boolean },
  adminsActivos: number,
  esUnoMismo = false,
): AccionDeUsuario[] {
  if (usuario.esDueno === true && !esUnoMismo) return ['editar']
  const acciones: AccionDeUsuario[] = ['editar', esUnoMismo ? 'mi-clave' : 'clave']
  const esUltimoAdmin = usuario.esAdmin && usuario.activo && adminsActivos <= 1
  if (esUltimoAdmin) return acciones
  acciones.push('rol')
  if (!usuario.esAdmin) acciones.push('permisos')
  acciones.push('activar')
  return acciones
}

/** Por qué no se ofrece desactivar a alguien, para decirlo en la fila. */
export function porQueNoSeDesactiva(usuario: { esDueno?: boolean }, esUnoMismo: boolean): string {
  return usuario.esDueno === true && !esUnoMismo
    ? 'Dueño del negocio: su clave, su rol y su correo los cambia solo él'
    : 'Único administrador: no se puede desactivar'
}
