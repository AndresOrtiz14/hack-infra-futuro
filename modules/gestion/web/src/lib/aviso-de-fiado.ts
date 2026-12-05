/**
 * EL AVISO AL DUEÑO: A QUIÉN SE LE DIO FIADO SIN QUE ÉL LO MARCARA.
 *
 * Fiar desde el mostrador pasó a necesitar el permiso de Fiado, porque el que
 * no lo tenía fiaba a ciegas (no podía ver cuánto le debía el cliente). Para
 * que nadie perdiera el fiado de un día para otro, el servidor se lo dio a
 * quien ya fiaba. El permiso es del dueño, así que el dueño tiene que
 * enterarse: esto arma lo que se le dice en Usuarios, y se acuerda de que ya
 * lo leyó para no repetírselo cada vez que entra.
 */

/** Las personas, dichas como se dicen: "Juan", "Juan y María", "Juan, María y Pedro". */
function enUnaFrase(nombres: string[]): string {
  if (nombres.length <= 1) return nombres[0] ?? ''
  return `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`
}

/** El texto del aviso, o `null` si no hay a quién nombrar. */
export function textoDelAvisoDeFiado(nombres: string[]): string | null {
  if (nombres.length === 0) return null
  const uno = nombres.length === 1
  return (
    `A ${enUnaFrase(nombres)} ${uno ? 'le' : 'les'} dimos el permiso de Fiado porque ya ` +
    `${uno ? 'fiaba' : 'fiaban'} desde el mostrador: así ${uno ? 'sigue' : 'siguen'} fiando como ` +
    `siempre, y ahora ${uno ? 've' : 'ven'} cuánto debe el cliente antes de fiarle. Si no quieres ` +
    'que alguien fíe, sácale Fiado en sus permisos.'
  )
}

type Almacen = Pick<Storage, 'getItem' | 'setItem'>

/** Dónde se acuerda a quiénes ya le nombró: por negocio. */
export function claveDelAvisoDeFiado(tenantId: string): string {
  return `gestio.aviso-de-fiado.${tenantId}`
}

/** Las personas que el dueño ya leyó en el aviso. Cualquier problema con el almacenamiento es "ninguna". */
function leidos(almacen: Almacen | null, tenantId: string): string[] {
  try {
    const valor: unknown = JSON.parse(almacen?.getItem(claveDelAvisoDeFiado(tenantId)) ?? '[]')
    return Array.isArray(valor) ? valor.filter((v): v is string => typeof v === 'string') : []
  } catch {
    return []
  }
}

/**
 * ¿Ya leyó el aviso con TODAS estas personas? Si aparece alguien que no leyó,
 * el aviso vuelve; si le sacó Fiado a uno de los que leyó, no vuelve por eso.
 * En el peor caso (sin almacenamiento) lo ve otra vez, que es mejor que no verlo.
 */
export function yaLeyoElAvisoDeFiado(almacen: Almacen | null, tenantId: string, usuarioIds: string[]): boolean {
  const vistos = new Set(leidos(almacen, tenantId))
  return usuarioIds.every((id) => vistos.has(id))
}

export function marcarLeidoElAvisoDeFiado(almacen: Almacen | null, tenantId: string, usuarioIds: string[]): void {
  try {
    const todos = [...new Set([...leidos(almacen, tenantId), ...usuarioIds])]
    almacen?.setItem(claveDelAvisoDeFiado(tenantId), JSON.stringify(todos))
  } catch {
    // Sin almacenamiento, el aviso se cierra igual en esta pantalla y vuelve la próxima vez.
  }
}
