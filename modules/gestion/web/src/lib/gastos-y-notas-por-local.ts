/**
 * DE QUÉ LOCAL ES CADA GASTO Y CADA NOTA DE CRÉDITO.
 *
 * Desde el 18-10-2026 el servidor guarda el local de los dos:
 *  - la nota de crédito es del local donde se hizo la devolución (ahí vuelve
 *    la mercadería y de ahí sale la plata), y no se emite desde "Todos los
 *    locales";
 *  - el gasto es del local de la caja con que se pagó, o del local donde se
 *    está; desde "Todos los locales" también puede ser General del negocio
 *    (el contador, la patente), que no es de ningún local y no se reparte.
 *
 * Un servidor anterior no manda el local (`undefined`): ahí todo se trata como
 * del local donde se está mirando, que es lo que la pantalla hacía hasta ahora.
 * `null` sí quiere decir algo: General del negocio.
 */

export const GENERAL_DEL_NEGOCIO = 'General del negocio'

export interface LocalConNombre {
  id: string
  nombre: string
}

interface ConLocal {
  sucursalId?: string | null
}

/** El nombre para la columna "Local". Vacío si el servidor no lo dijo. */
export function nombreDelLocal(sucursalId: string | null | undefined, locales: readonly LocalConNombre[]): string {
  if (sucursalId === null) return GENERAL_DEL_NEGOCIO
  if (sucursalId === undefined) return ''
  return locales.find((l) => l.id === sucursalId)?.nombre ?? 'Otro local'
}

/**
 * Parado en un local: sus gastos por un lado y los generales del negocio por
 * otro, que se muestran aparte y no se le restan a lo que vendió ese local. En
 * "Todos los locales" van todos juntos: ahí sí es la plata del negocio entero.
 */
export function partirGastos<T extends ConLocal>(gastos: readonly T[], consolidado: boolean): { propios: T[]; generales: T[] } {
  if (consolidado) return { propios: [...gastos], generales: [] }
  return {
    propios: gastos.filter((g) => g.sucursalId !== null),
    generales: gastos.filter((g) => g.sucursalId === null),
  }
}

export interface TotalDeLocal {
  /** `null` = General del negocio. */
  id: string | null
  nombre: string
  total: number
}

/**
 * Cuánto se gastó en cada local, con una fila "General del negocio" al final.
 * La suma de las filas es el total del negocio: nada se reparte ni se cuenta
 * dos veces. Solo aparecen los locales con gastos.
 */
export function totalesPorLocal<T extends ConLocal & { monto: number }>(
  gastos: readonly T[],
  locales: readonly LocalConNombre[],
): TotalDeLocal[] {
  const porLocal = new Map<string | null, number>()
  for (const g of gastos) {
    const clave = g.sucursalId === undefined ? '' : g.sucursalId
    porLocal.set(clave, (porLocal.get(clave) ?? 0) + g.monto)
  }
  const filas: TotalDeLocal[] = []
  for (const l of locales) {
    const total = porLocal.get(l.id)
    if (total !== undefined) filas.push({ id: l.id, nombre: l.nombre, total })
  }
  for (const [id, total] of porLocal) {
    if (id === null || id === '' || locales.some((l) => l.id === id)) continue
    filas.push({ id, nombre: 'Otro local', total })
  }
  const sinDato = porLocal.get('')
  if (sinDato !== undefined) filas.push({ id: '', nombre: 'Sin local', total: sinDato })
  const general = porLocal.get(null)
  if (general !== undefined) filas.push({ id: null, nombre: GENERAL_DEL_NEGOCIO, total: general })
  return filas
}

/**
 * DE QUÉ LOCAL VA A QUEDAR EL GASTO, para decirlo en la ventana antes de
 * guardar. Es la misma regla del servidor:
 *  - parado en un local, es de ese local (y solo se ven sus cajas y las del negocio);
 *  - desde "Todos los locales" con la caja de un local, es de ese local;
 *  - desde "Todos los locales" con el banco o una billetera, se elige: un local
 *    o General del negocio.
 */
export function localDelGastoEnLaVentana(p: {
  consolidado: boolean
  /** El local de la cuenta elegida: `null` si es del negocio, `undefined` si no se sabe. */
  localDeLaCuenta: string | null | undefined
}): { tipo: 'el-de-aca' } | { tipo: 'el-de-la-caja'; sucursalId: string } | { tipo: 'se-elige' } {
  if (!p.consolidado) return { tipo: 'el-de-aca' }
  if (typeof p.localDeLaCuenta === 'string') return { tipo: 'el-de-la-caja', sucursalId: p.localDeLaCuenta }
  return { tipo: 'se-elige' }
}

/**
 * El local que se propone para la nota de crédito desde "Todos los locales": el
 * de la venta, si sigue abierto, porque casi siempre se devuelve donde se
 * compró. Si no, ninguno: que la persona elija y no se haga en uno al azar.
 */
export function localPropuestoParaLaNota(
  localDeLaVenta: string | null | undefined,
  abiertos: readonly LocalConNombre[],
): string {
  if (localDeLaVenta && abiertos.some((l) => l.id === localDeLaVenta)) return localDeLaVenta
  return abiertos.length === 1 ? abiertos[0].id : ''
}

/**
 * Los borradores que se pueden reusar al reintentar una nota: los del local
 * donde se va a hacer. Uno de otro local el servidor no lo emite desde acá.
 * Sin el dato (servidor anterior), todos, como antes.
 */
export function borradoresDelLocal<T extends ConLocal>(borradores: readonly T[], local: string | null): T[] {
  if (local === null) return [...borradores]
  return borradores.filter((b) => b.sucursalId === undefined || b.sucursalId === local)
}
