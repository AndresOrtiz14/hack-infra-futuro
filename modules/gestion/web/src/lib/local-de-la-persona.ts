import type { LocalActivo, Sucursal } from '../api/sucursales'

/** Lo que el selector manda para "Todos los locales": el servidor lo guarda como `null`. */
export const TODOS_LOS_LOCALES = ''

/** Lo mínimo de una persona para decir dónde trabaja. */
interface Persona {
  esAdmin: boolean
  activo: boolean
  sucursalId?: string | null
  /** Los otros locales donde también trabaja (24-10-2026). */
  otrosLocales?: string[]
}

/** Los locales abiertos, que son los únicos donde se puede poner a alguien. */
function abiertos(locales: Sucursal[]): Sucursal[] {
  return locales.filter((l) => l.activa)
}

/**
 * SE PREGUNTA EL LOCAL SOLO SI HAY DÓNDE ELEGIR. Con un local abierto, ese es
 * el de todos y preguntarlo es un paso de más sin decisión detrás.
 */
export function hayQueElegirLocal(locales: Sucursal[]): boolean {
  return abiertos(locales).length > 1
}

/**
 * Las opciones del selector "Local donde trabaja". "Todos los locales" solo
 * para el administrador: quien no lo es y mira todos ve la caja, el stock y
 * las ventas de cada local, y el servidor tampoco se lo deja guardar.
 */
export function opcionesDeLocal(
  locales: Sucursal[],
  esAdmin: boolean,
): { valor: string; etiqueta: string }[] {
  const porLocal = abiertos(locales).map((l) => ({ valor: l.id, etiqueta: l.nombre }))
  return esAdmin ? [{ valor: TODOS_LOS_LOCALES, etiqueta: 'Todos los locales' }, ...porLocal] : porLocal
}

/**
 * Con qué local arranca el selector. El que ya tiene, si sigue abierto; si
 * no, "Todos" para el administrador y NADA para el resto, para que el dueño
 * elija a conciencia en vez de dejar a la persona en el primer local de la
 * lista sin darse cuenta.
 */
export function localInicial(locales: Sucursal[], persona: Pick<Persona, 'esAdmin' | 'sucursalId'>): string {
  const actual = persona.sucursalId ?? null
  if (actual !== null && abiertos(locales).some((l) => l.id === actual)) return actual
  return persona.esAdmin ? TODOS_LOS_LOCALES : ''
}

/**
 * Lo que viaja al servidor desde el valor del selector: "Todos" es `null`.
 * Vacío para quien no es admin significa que no eligió, y no se manda.
 */
export function sucursalParaGuardar(valor: string, esAdmin: boolean): string | null | undefined {
  if (valor !== TODOS_LOS_LOCALES) return valor
  return esAdmin ? null : undefined
}

/**
 * Dónde trabaja, dicho para la lista de Usuarios. Vacío con un solo local:
 * ahí todos trabajan en el mismo y repetirlo en cada fila es ruido.
 */
export function dondeTrabaja(locales: Sucursal[], persona: Persona): string {
  if (!hayQueElegirLocal(locales)) return ''
  const local = locales.find((l) => l.id === persona.sucursalId)
  if (local !== undefined) {
    const nombre = (l: Sucursal) => (l.activa ? l.nombre : `${l.nombre} (cerrado)`)
    // Con varios locales, todos: "Centro y Norte" (24-10-2026).
    const otros = (persona.otrosLocales ?? [])
      .map((id) => locales.find((l) => l.id === id))
      .filter((l): l is Sucursal => l !== undefined && l.id !== local.id)
    return enLista([local, ...otros].map(nombre))
  }
  return persona.esAdmin ? 'Todos los locales' : 'Sin local asignado'
}

/** "Centro", "Centro y Norte", "Centro, Norte y Sur". */
function enLista(nombres: string[]): string {
  if (nombres.length <= 1) return nombres[0] ?? ''
  return `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`
}

/**
 * LOS OTROS LOCALES QUE SE LE PUEDEN SUMAR a quien trabaja en `principal`
 * (24-10-2026): los abiertos, menos ese. Vacío si trabaja en "Todos los
 * locales" o todavía no se eligió dónde.
 */
export function otrosLocalesPosibles(locales: Sucursal[], principal: string): Sucursal[] {
  if (principal === TODOS_LOS_LOCALES) return []
  return abiertos(locales).filter((l) => l.id !== principal)
}

/**
 * Los otros locales con que arranca el formulario: los que ya tiene y siguen
 * abiertos, sin el principal.
 */
export function otrosLocalesIniciales(locales: Sucursal[], persona: Pick<Persona, 'sucursalId' | 'otrosLocales'>): string[] {
  const ids = new Set(abiertos(locales).map((l) => l.id))
  return (persona.otrosLocales ?? []).filter((id) => ids.has(id) && id !== persona.sucursalId)
}

/**
 * ¿TIENE QUE ELEGIR EN QUÉ LOCAL TRABAJA AL ENTRAR? (24-10-2026). Sí cuando
 * trabaja en más de un local (puede elegir pero no ver "Todos los locales") y
 * todavía no eligió en esta sesión: entrar borra el local guardado.
 */
export function eligeLocalAlEntrar(local: LocalActivo | null, guardado: string | null): boolean {
  if (local === null || guardado !== null) return false
  return local.puedeElegir && local.puedeVerTodos === false && local.disponibles.length > 1
}

/**
 * QUIÉNES TRABAJAN EN LA CASA MATRIZ PORQUE NADIE LES ASIGNÓ UN LOCAL: activas,
 * que no son administradoras, sin local o con uno que ya no opera. Con un solo
 * local no falta nada.
 */
export function sinLocalAsignado<T extends Persona>(locales: Sucursal[], personas: T[]): T[] {
  if (!hayQueElegirLocal(locales)) return []
  const ids = new Set(abiertos(locales).map((l) => l.id))
  return personas.filter((p) => p.activo && !p.esAdmin && !(p.sucursalId != null && ids.has(p.sucursalId)))
}

/** El nombre de la casa matriz, para decir dónde queda trabajando quien no tiene local. */
export function nombreDeLaCasaMatriz(locales: Sucursal[]): string {
  return locales.find((l) => l.esCasaMatriz)?.nombre ?? 'el local principal'
}

/**
 * EL AVISO AL ABRIR OTRO LOCAL, o `null` si todavía hay uno solo. Hasta el
 * segundo local todos trabajaban en el mismo; desde ahí, cada persona tiene
 * que quedar en el suyo, y mientras tanto queda en el local principal.
 */
export function avisoAlAbrirOtroLocal(abiertosAhora: number, locales: Sucursal[]): string | null {
  if (abiertosAhora <= 1) return null
  return (
    `Ahora tienes ${abiertosAhora} locales. En Usuarios elige en cuál trabaja cada persona: ` +
    `mientras no lo hagas, quien no es administrador vende, cobra y mueve stock en ${nombreDeLaCasaMatriz(locales)}.`
  )
}

/**
 * LO QUE SE LE DICE A QUIEN NO TIENE LOCAL ASIGNADO en un negocio con varios,
 * o `null` si no corresponde. El servidor la deja en el local principal (nunca
 * en "Todos los locales"); sin este aviso no sabría por qué sus ventas quedan
 * ahí, ni a quién pedirle que lo arregle.
 */
export function avisoDeLocalPorAsignar(local: LocalActivo | null): string | null {
  if (local === null || local.localPorAsignar !== true) return null
  const donde = local.disponibles.find((s) => s.id === local.sucursalId)?.nombre ?? 'el local principal'
  return `Todavía no tienes un local asignado. Mientras tanto, lo que vendas y cobres queda en ${donde}. Pídele a tu administrador que te asigne el tuyo en Usuarios.`
}
