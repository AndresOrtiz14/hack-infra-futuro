import { describe, expect, it } from 'vitest'
import {
  alturasDeBarras,
  arcoDeDona,
  areaSuave,
  intensidadesDeRueda,
  lineaSuave,
  lineasDeGrilla,
  porcionesDeRueda,
  puntos,
} from './graficos'

describe('puntos', () => {
  it('sin serie no hay nada que dibujar', () => {
    expect(puntos([])).toEqual([])
  })

  it('reparte los puntos de borde a borde', () => {
    const ps = puntos([1, 2, 3], 32)
    expect(ps.map((p) => p.x)).toEqual([0, 50, 100])
  })

  it('un solo dato va al medio y plano, no pegado a un borde', () => {
    const ps = puntos([500], 32)
    expect(ps[0].x).toBe(50)
  })

  it('EL PISO ES EL CERO, no el mínimo de la serie', () => {
    // Es el punto: con 100 y 110, escalar desde el mínimo dibuja un derrumbe
    // donde hubo una diferencia del diez por ciento.
    const ps = puntos([100, 110], 32)
    expect(ps[0].y).toBeGreaterThan(0)
    expect(ps[1].y).toBe(0)
  })

  it('el valor más alto toca el techo y el cero toca el piso', () => {
    const ps = puntos([0, 50], 32)
    expect(ps[0].y).toBe(32)
    expect(ps[1].y).toBe(0)
  })

  it('una serie toda en cero no revienta por dividir por cero', () => {
    expect(() => puntos([0, 0, 0], 32)).not.toThrow()
  })
})

describe('lineaSuave', () => {
  it('sin serie devuelve vacío, no un path roto', () => {
    expect(lineaSuave([])).toBe('')
  })

  it('empieza en el primer punto', () => {
    expect(lineaSuave(puntos([1, 2]))).toMatch(/^M0 /)
  })

  it('con un solo dato dibuja una recta de lado a lado', () => {
    expect(lineaSuave(puntos([7]))).toContain('L100')
  })
})

describe('areaSuave', () => {
  it('cierra contra el piso para poder rellenarla', () => {
    expect(areaSuave(puntos([1, 5, 3], 32), 32)).toMatch(/Z$/)
  })

  it('sin serie no dibuja nada', () => {
    expect(areaSuave([], 32)).toBe('')
  })
})

describe('alturasDeBarras', () => {
  it('la barra más alta llega al tope', () => {
    expect(alturasDeBarras([10, 20, 40])[2]).toBe(100)
  })

  it('lo que no se vendió queda en cero, sin barra', () => {
    expect(alturasDeBarras([0, 40])[0]).toBe(0)
  })

  it('VENDER POCO NO ES NO VENDER: una barra chica igual se ve', () => {
    // Sin el mínimo, un día de $500 contra uno de $900.000 quedaba en cero
    // pixeles y se leía como un día sin ventas.
    expect(alturasDeBarras([500, 900000])[0]).toBeGreaterThanOrEqual(3)
  })
})

describe('lineasDeGrilla', () => {
  it('van de un borde al otro', () => {
    expect(lineasDeGrilla(4)).toEqual([0, 100 / 3, (2 * 100) / 3, 100])
  })
})

describe('la rueda', () => {
  it('reparte la vuelta según la parte de cada uno, desde las 12 y una detrás de otra', () => {
    expect(porcionesDeRueda([0.5, 0.25, 0.25])).toEqual([
      { desde: 0, hasta: 0.5 },
      { desde: 0.5, hasta: 0.75 },
      { desde: 0.75, hasta: 1 },
    ])
  })

  it('aunque las partes no sumen uno, la rueda se cierra', () => {
    const ps = porcionesDeRueda([3, 1])
    expect(ps[0]).toEqual({ desde: 0, hasta: 0.75 })
    expect(ps[1].hasta).toBeCloseTo(1)
  })

  it('sin nada que repartir no dibuja porciones', () => {
    expect(porcionesDeRueda([0, 0]).every((p) => p.desde === p.hasta)).toBe(true)
    expect(arcoDeDona({ desde: 0, hasta: 0 })).toBe('')
  })

  it('la primera porción parte arriba, al centro, y gira como el reloj', () => {
    expect(arcoDeDona({ desde: 0, hasta: 0.25 })).toBe('M50 0 A50 50 0 0 1 100 50 L82 50 A32 32 0 0 0 50 18 Z')
  })

  it('más de media vuelta usa el arco largo', () => {
    expect(arcoDeDona({ desde: 0, hasta: 0.75 })).toContain('A50 50 0 1 1')
  })

  it('UNA SOLA PORCIÓN QUE ES TODO se dibuja igual, entera y sin costura', () => {
    // El arco de 360° no existe en SVG: empieza y termina en el mismo punto y no se ve. Van dos
    // círculos, el de afuera y el de adentro en sentido contrario, sin líneas rectas que marquen un corte.
    expect(arcoDeDona({ desde: 0, hasta: 1 })).toBe(
      'M50 0 A50 50 0 1 1 50 100 A50 50 0 1 1 50 0 Z M50 18 A32 32 0 1 0 50 82 A32 32 0 1 0 50 18 Z',
    )
  })

  it('el azul va de pleno a claro, y el más claro todavía se ve', () => {
    expect(intensidadesDeRueda(5)).toEqual([1, 0.8, 0.6, 0.4, 0.2])
    expect(intensidadesDeRueda(1)).toEqual([1])
    expect(Math.min(...intensidadesDeRueda(7))).toBe(0.2)
  })
})
