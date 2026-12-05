import { describe, expect, it } from 'vitest'
import { NOMBRE_DEL_ROLLO, claseDelRollo, rolloGuardado } from './rollo'

function almacen(inicial: Record<string, string> = {}) {
  const datos = new Map(Object.entries(inicial))
  return {
    getItem: (k: string) => datos.get(k) ?? null,
    setItem: (k: string, v: string) => void datos.set(k, v),
    removeItem: (k: string) => void datos.delete(k),
  }
}

describe('el rollo de este equipo', () => {
  it('sin elegir nada, el de 80 mm, que es el del almacén', () => {
    expect(rolloGuardado(almacen())).toBe('80')
  })

  it('el equipo con térmica angosta se acuerda de sus 58 mm', () => {
    expect(rolloGuardado(almacen({ 'gestio.rollo': '58' }))).toBe('58')
  })

  it('un valor raro guardado no rompe la impresión: se vuelve al de 80', () => {
    expect(rolloGuardado(almacen({ 'gestio.rollo': '112' }))).toBe('80')
  })

  it('sin almacenamiento (modo privado) igual se imprime', () => {
    const roto = {
      getItem: () => {
        throw new Error('bloqueado')
      },
      setItem: () => undefined,
      removeItem: () => undefined,
    }
    expect(rolloGuardado(roto)).toBe('80')
  })

  it('solo el angosto marca la página: el de 80 imprime como siempre', () => {
    expect(claseDelRollo('58')).toBe('rollo-58')
    expect(claseDelRollo('80')).toBeNull()
  })

  it('los dos se nombran en milímetros, que es como se compra el rollo', () => {
    expect(NOMBRE_DEL_ROLLO['58']).toContain('58 mm')
    expect(NOMBRE_DEL_ROLLO['80']).toContain('80 mm')
  })
})
