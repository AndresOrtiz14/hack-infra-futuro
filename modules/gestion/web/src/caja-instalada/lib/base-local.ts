/**
 * LA BASE DE LA CAJA EN EL COMPUTADOR: IndexedDB, que sobrevive a recargar la
 * página, a cerrar el programa y a apagar el computador (30-10-2026).
 *
 * Dos tablas:
 * - `lo-ultimo`: lo último que se supo del servidor para poder vender sin
 *   internet (el catálogo, las promociones, los clientes, el turno). Ver
 *   `lo-ultimo.ts`.
 * - `ventas-por-subir`: la cola de las ventas hechas sin internet. Ver
 *   `cola.ts`.
 * - `folios-de-la-caja`: los bloques de folios que se apartó esta caja y
 *   cuáles ya salieron en un papel. Ver `folios-propios.ts`.
 *
 * Se abre siempre con la misma versión desde acá: si cada tabla abriera la
 * base por su cuenta con un número distinto, la segunda no podría (IndexedDB
 * no deja abrir una versión más vieja que la guardada). La misma idea de la
 * base del aparato del restaurant (`higestio-restaurant/web/src/lib/base-del-aparato.ts`).
 *
 * Si el navegador no la deja abrir (una ventana privada, el almacenamiento
 * bloqueado), cada tabla sigue en la memoria de la pestaña: la caja vende y
 * sube igual mientras no se recargue.
 *
 * GUARDAR DICE SI GUARDÓ (auditoría del front 12-11-2026, C5). Con el disco
 * lleno, la base deja leer pero no escribir: lo guardado quedaba solo en la
 * memoria sin avisar a nadie, y al leer ganaba la copia vieja del disco. La
 * caja entregaba el mismo folio otra vez (1001, 1002, 1002, 1002) y decía que
 * la venta "queda guardada en este computador" cuando un F5 la borraba. Ahora
 * `poner` contesta si quedó en el computador, y al leer gana la copia de la
 * memoria, que es la más nueva.
 */

const BASE = 'higestio-caja-instalada'
/**
 * 1: lo último que se supo y las ventas por subir (30-10-2026).
 * 2: los folios de la caja (30-10-2026). Se sube al agregar una tabla; las de
 * antes quedan como estaban (`onupgradeneeded` solo crea las que faltan).
 */
const VERSION = 2
export const TABLAS = ['lo-ultimo', 'ventas-por-subir', 'folios-de-la-caja'] as const
export type Tabla = (typeof TABLAS)[number]

/** Dónde se guarda una tabla. En el computador es IndexedDB; en las pruebas, la memoria. */
export interface Almacen<T extends { clave: string }> {
  todos(): Promise<T[]>
  leer(clave: string): Promise<T | undefined>
  /**
   * Guarda y contesta si quedó de verdad (`false`: quedó solo en la memoria de
   * esta pestaña, porque la base no abre o no deja escribir; un F5 lo borra).
   */
  poner(dato: T): Promise<boolean>
  quitar(clave: string): Promise<void>
}

export function almacenEnMemoria<T extends { clave: string }>(inicial: T[] = []): Almacen<T> {
  const datos = new Map(inicial.map((d) => [d.clave, structuredClone(d)]))
  return {
    todos: () => Promise.resolve([...datos.values()].map((d) => structuredClone(d))),
    leer: (clave) => Promise.resolve(datos.has(clave) ? structuredClone(datos.get(clave) as T) : undefined),
    poner: (d) => {
      datos.set(d.clave, structuredClone(d))
      return Promise.resolve(true)
    },
    quitar: (clave) => {
      datos.delete(clave)
      return Promise.resolve()
    },
  }
}

let base: Promise<IDBDatabase | null> | null = null

/**
 * Abre la base. Si no se puede ahora (otra pestaña con una versión vieja de la
 * caja la tiene abierta y no la suelta, o falló), esta vez se sigue en la
 * memoria y la próxima se vuelve a probar.
 */
function abrir(): Promise<IDBDatabase | null> {
  return (base ??= new Promise<IDBDatabase | null>((resolver) => {
    let resuelto = false
    const sinBase = () => {
      if (resuelto) return
      resuelto = true
      base = null
      resolver(null)
    }
    try {
      const pedido = indexedDB.open(BASE, VERSION)
      pedido.onupgradeneeded = () => {
        for (const tabla of TABLAS) {
          if (!pedido.result.objectStoreNames.contains(tabla)) pedido.result.createObjectStore(tabla, { keyPath: 'clave' })
        }
      }
      pedido.onsuccess = () => {
        if (resuelto) return pedido.result.close()
        resuelto = true
        // Una versión más nueva de la caja (en otra pestaña) necesita subir la
        // base: esta conexión se suelta para no trabarla.
        pedido.result.onversionchange = () => {
          pedido.result.close()
          base = null
        }
        resolver(pedido.result)
      }
      pedido.onerror = sinBase
      pedido.onblocked = sinBase
    } catch {
      sinBase()
    }
  }))
}

/** Lo mínimo de una tabla de la base: lo que hace IndexedDB y, en las pruebas, un disco de mentira. */
export interface TablaDeLaBase<T> {
  todos(): Promise<T[]>
  leer(clave: string): Promise<T | undefined>
  poner(dato: T): Promise<void>
  quitar(clave: string): Promise<void>
}

/**
 * Una tabla de la base, con la memoria de la pestaña de respaldo. Lo que quedó
 * en la memoria porque la base no abría o no dejaba escribir se sigue viendo
 * (gana sobre la copia del disco, que es más vieja) y pasa a la base la
 * próxima vez que se guarda. `poner` contesta si quedó en el disco.
 */
export function almacenConRespaldo<T extends { clave: string }>(base: TablaDeLaBase<T>): Almacen<T> {
  const respaldo = almacenEnMemoria<T>()
  return {
    todos: async () => {
      const enMemoria = await respaldo.todos()
      try {
        const enLaBase = await base.todos()
        // Lo de la memoria es lo más nuevo: está ahí porque no se pudo escribir
        // en el disco. Con la copia vieja del disco, el folio ya entregado
        // volvía a salir.
        const enLaPestana = new Set(enMemoria.map((d) => d.clave))
        return [...enLaBase.filter((d) => !enLaPestana.has(d.clave)), ...enMemoria]
      } catch {
        return enMemoria
      }
    },
    leer: async (clave) => {
      const enMemoria = await respaldo.leer(clave)
      if (enMemoria !== undefined) return enMemoria
      try {
        return await base.leer(clave)
      } catch {
        return undefined
      }
    },
    poner: (d) =>
      base
        .poner(d)
        .then(() => respaldo.quitar(d.clave))
        .then(() => true)
        .catch(() => respaldo.poner(d).then(() => false)),
    quitar: async (clave) => {
      await respaldo.quitar(clave)
      await base.quitar(clave).catch(() => undefined)
    },
  }
}

/** Una tabla de la base del computador (IndexedDB), con la memoria de la pestaña de respaldo. */
export function almacenEnElComputador<T extends { clave: string }>(tabla: Tabla): Almacen<T> {
  if (typeof indexedDB === 'undefined') {
    // Sin IndexedDB todo queda en la pestaña: guardar nunca es "en el computador".
    const enLaPestana = almacenEnMemoria<T>()
    return { ...enLaPestana, poner: (d) => enLaPestana.poner(d).then(() => false) }
  }
  const en = async <R,>(modo: IDBTransactionMode, hacer: (t: IDBObjectStore) => IDBRequest<R>): Promise<R> => {
    const db = await abrir()
    if (!db) throw new Error('sin IndexedDB')
    return new Promise<R>((resolver, rechazar) => {
      const tx = db.transaction(tabla, modo)
      const pedido = hacer(tx.objectStore(tabla))
      tx.oncomplete = () => resolver(pedido.result)
      tx.onerror = () => rechazar(tx.error)
      tx.onabort = () => rechazar(tx.error)
    })
  }
  return almacenConRespaldo<T>({
    todos: () => en('readonly', (t) => t.getAll() as IDBRequest<T[]>),
    leer: (clave) => en('readonly', (t) => t.get(clave) as IDBRequest<T | undefined>),
    poner: (d) => en('readwrite', (t) => t.put(d)).then(() => undefined),
    quitar: (clave) => en('readwrite', (t) => t.delete(clave)).then(() => undefined),
  })
}
