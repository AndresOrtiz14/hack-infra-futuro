import { describe, expect, it } from 'vitest'
import {
  archivosDeLaLeccion,
  claveDeLasLecciones,
  duracionLegible,
  LECCIONES_EN_VIDEO,
  leccionesPara,
  leccionesVistas,
  leccionParaEmpezar,
  marcarVista,
  juntarLecciones,
} from './lecciones'
import { PARTES } from './recorrido'

function almacenDePrueba(inicial: Record<string, string> = {}) {
  const datos = { ...inicial }
  return {
    datos,
    getItem: (k: string) => datos[k] ?? null,
    setItem: (k: string, v: string) => {
      datos[k] = v
    },
  }
}

describe('las lecciones en video', () => {
  it('hay una por cada parte del recorrido, en el mismo orden', () => {
    expect(LECCIONES_EN_VIDEO.map((l) => l.parte)).toEqual(PARTES.map((p) => p.id))
  })

  it('cada persona ve solo las de las partes que puede ver', () => {
    const cajera = [{ id: 'mapa' }, { id: 'vender' }, { id: 'caja' }, { id: 'ventas' }]
    expect(leccionesPara(cajera).map((l) => l.parte)).toEqual(['mapa', 'vender', 'caja', 'ventas'])
  })

  it('respeta el orden de las lecciones aunque las partes lleguen en otro', () => {
    expect(leccionesPara([{ id: 'caja' }, { id: 'mapa' }]).map((l) => l.parte)).toEqual(['mapa', 'caja'])
  })

  it('sin partes no hay lecciones', () => {
    expect(leccionesPara([])).toEqual([])
  })

  it('cada lección tiene su video y su portada por formato', () => {
    expect(archivosDeLaLeccion('vender', 'celular')).toEqual({
      video: '/aprende/vender-celular.mp4',
      portada: '/aprende/vender-celular.webp',
    })
  })

  it('los textos no traen guiones ni emojis, y hablan de tú', () => {
    for (const l of LECCIONES_EN_VIDEO) {
      for (const texto of [l.titulo, l.texto]) {
        expect(texto).not.toMatch(/[-–—]/)
        expect(texto).not.toMatch(/\p{Extended_Pictographic}/u)
        expect(texto).not.toMatch(/\b(tenés|podés|mirá|tocá|buscá|anotá|cobrá)\b/)
      }
    }
  })
})

describe('la duración', () => {
  it('se escribe como en un reproductor', () => {
    expect(duracionLegible(35.4)).toBe('0:35')
    expect(duracionLegible(65)).toBe('1:05')
  })

  it('lo que no es un número no se escribe', () => {
    expect(duracionLegible(Number.NaN)).toBe('')
    expect(duracionLegible(Number.POSITIVE_INFINITY)).toBe('')
  })
})

describe('las que ya vio', () => {
  it('se guardan por negocio y por persona', () => {
    const almacen = almacenDePrueba()
    marcarVista(almacen, 't1', 'u1', 'vender')
    expect(leccionesVistas(almacen, 't1', 'u1')).toEqual(['vender'])
    expect(leccionesVistas(almacen, 't1', 'u2')).toEqual([])
    expect(Object.keys(almacen.datos)).toEqual([claveDeLasLecciones('t1', 'u1')])
  })

  it('no se repiten', () => {
    const almacen = almacenDePrueba()
    marcarVista(almacen, 't', 'u', 'caja')
    expect(marcarVista(almacen, 't', 'u', 'caja')).toEqual(['caja'])
  })

  it('un valor roto cuenta como ninguna', () => {
    const almacen = almacenDePrueba({ [claveDeLasLecciones('t', 'u')]: '{no es json' })
    expect(leccionesVistas(almacen, 't', 'u')).toEqual([])
  })

  it('sin almacenamiento no se rompe', () => {
    expect(leccionesVistas(null, 't', 'u')).toEqual([])
    expect(marcarVista(null, 't', 'u', 'mapa')).toEqual(['mapa'])
  })

  it('empieza por la primera que no vio, y si las vio todas, por el principio', () => {
    const lecciones = LECCIONES_EN_VIDEO.slice(0, 3)
    expect(leccionParaEmpezar(lecciones, [])).toBe(0)
    expect(leccionParaEmpezar(lecciones, ['mapa'])).toBe(1)
    expect(leccionParaEmpezar(lecciones, ['mapa', 'productos', 'vender'])).toBe(0)
  })
})

// Auditoría 19-10: las lecciones vistas quedan también en el servidor, por persona.
describe('juntarLecciones', () => {
  it('suma las de otro equipo a las de este, y dice cuáles faltan arriba', () => {
    expect(juntarLecciones(['pos'], ['caja'])).toEqual({ todas: ['caja', 'pos'], porSubir: ['pos'] })
  })

  it('con un servidor de antes (sin respuesta) quedan las de acá', () => {
    expect(juntarLecciones(['pos'], null)).toEqual({ todas: ['pos'], porSubir: [] })
  })
})
