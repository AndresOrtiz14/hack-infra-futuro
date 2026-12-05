import { describe, expect, it } from 'vitest'
import { almacenConRespaldo, type TablaDeLaBase } from './base-local'

/**
 * Un disco de mentira que se puede llenar: con el disco lleno deja leer pero
 * no escribir, que es justo lo que hace IndexedDB sin cuota (C5).
 */
function discoQueSeLlena<T extends { clave: string }>() {
  const datos = new Map<string, T>()
  let lleno = false
  const tabla: TablaDeLaBase<T> = {
    todos: () => Promise.resolve([...datos.values()].map((d) => structuredClone(d))),
    leer: (clave) => Promise.resolve(datos.has(clave) ? structuredClone(datos.get(clave) as T) : undefined),
    poner: (d) => {
      if (lleno) return Promise.reject(new DOMException('sin espacio', 'QuotaExceededError'))
      datos.set(d.clave, structuredClone(d))
      return Promise.resolve()
    },
    quitar: (clave) => {
      datos.delete(clave)
      return Promise.resolve()
    },
  }
  return {
    tabla,
    llenar: (si = true) => {
      lleno = si
    },
    enElDisco: () => [...datos.values()],
  }
}

/*
 * GUARDAR DICE SI GUARDÓ (auditoría del front 12-11-2026, C5). Con el disco
 * lleno lo guardado quedaba solo en la memoria sin avisar, y al leer ganaba la
 * copia vieja del disco.
 */
describe('la base del computador con el disco lleno', () => {
  it('guardar contesta si quedó en el disco', async () => {
    const disco = discoQueSeLlena<{ clave: string; n: number }>()
    const almacen = almacenConRespaldo(disco.tabla)

    expect(await almacen.poner({ clave: 'a', n: 1 })).toBe(true)
    disco.llenar()
    expect(await almacen.poner({ clave: 'a', n: 2 })).toBe(false)
  })

  it('al leer gana lo de la memoria, que es más nuevo que la copia del disco', async () => {
    const disco = discoQueSeLlena<{ clave: string; n: number }>()
    const almacen = almacenConRespaldo(disco.tabla)
    await almacen.poner({ clave: 'a', n: 1 })
    disco.llenar()
    await almacen.poner({ clave: 'a', n: 2 })

    expect(await almacen.todos()).toEqual([{ clave: 'a', n: 2 }])
    expect(await almacen.leer('a')).toEqual({ clave: 'a', n: 2 })
    expect(disco.enElDisco()).toEqual([{ clave: 'a', n: 1 }])
  })

  it('cuando el disco vuelve a tener espacio, lo de la memoria pasa al disco', async () => {
    const disco = discoQueSeLlena<{ clave: string; n: number }>()
    const almacen = almacenConRespaldo(disco.tabla)
    disco.llenar()
    await almacen.poner({ clave: 'a', n: 2 })
    disco.llenar(false)

    expect(await almacen.poner({ clave: 'a', n: 3 })).toBe(true)
    expect(disco.enElDisco()).toEqual([{ clave: 'a', n: 3 }])
    expect(await almacen.todos()).toEqual([{ clave: 'a', n: 3 }])
  })
})
