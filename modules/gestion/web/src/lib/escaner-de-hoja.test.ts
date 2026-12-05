import { describe, expect, it } from 'vitest'
import {
  aGrises,
  buscarHoja,
  cuantoSeMovio,
  enderezar,
  estirarContraste,
  franja,
  hojaConfiable,
  homografia,
  listaParaSacar,
  nitidez,
  nitidezDeLaHoja,
  NITIDEZ_MINIMA,
  revisarLaFoto,
  umbralDeOtsu,
  type Esquinas,
  type Gris,
} from './escaner-de-hoja'

/** Un mesón oscuro con una hoja clara de cuatro puntas, y rayas de "texto" adentro. */
function mesonConHoja(ancho: number, alto: number, esquinas: Esquinas, conTexto = true): Gris {
  const datos = new Uint8ClampedArray(ancho * alto).fill(40)
  const adentro = (x: number, y: number) => {
    let signo = 0
    for (let i = 0; i < 4; i += 1) {
      const a = esquinas[i]
      const b = esquinas[(i + 1) % 4]
      const c = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)
      if (c === 0) continue
      if (signo === 0) signo = Math.sign(c)
      else if (Math.sign(c) !== signo) return false
    }
    return true
  }
  for (let y = 0; y < alto; y += 1) {
    for (let x = 0; x < ancho; x += 1) {
      if (adentro(x + 0.5, y + 0.5)) datos[y * ancho + x] = conTexto && y % 6 === 0 && x % 9 < 6 ? 90 : 225
    }
  }
  return { ancho, alto, datos }
}

const DERECHA: Esquinas = [
  { x: 40, y: 30 },
  { x: 160, y: 30 },
  { x: 160, y: 190 },
  { x: 40, y: 190 },
]
const TORCIDA: Esquinas = [
  { x: 55, y: 25 },
  { x: 165, y: 45 },
  { x: 145, y: 190 },
  { x: 35, y: 172 },
]

const cerca = (a: number, b: number, tolerancia: number) => Math.abs(a - b) <= tolerancia

describe('buscarHoja', () => {
  it('encuentra las cuatro puntas de una hoja derecha', () => {
    const hoja = buscarHoja(mesonConHoja(200, 220, DERECHA, false))
    expect(hoja).not.toBeNull()
    hoja?.esquinas.forEach((p, i) => {
      expect(cerca(p.x, DERECHA[i].x, 2)).toBe(true)
      expect(cerca(p.y, DERECHA[i].y, 2)).toBe(true)
    })
    expect(hoja?.tocaElBorde).toBe(false)
  })

  it('encuentra las puntas de una hoja girada y en perspectiva', () => {
    const hoja = buscarHoja(mesonConHoja(200, 220, TORCIDA))
    hoja?.esquinas.forEach((p, i) => {
      expect(cerca(p.x, TORCIDA[i].x, 3)).toBe(true)
      expect(cerca(p.y, TORCIDA[i].y, 3)).toBe(true)
    })
    expect(hojaConfiable(hoja)).toBe(true)
  })

  it('sin nada claro no inventa una hoja', () => {
    expect(buscarHoja({ ancho: 50, alto: 50, datos: new Uint8ClampedArray(2500).fill(40) })).toBeNull()
  })

  it('la hoja que llena la foto hasta el borde no se recorta: puede comerse un costado', () => {
    const hasta: Esquinas = [
      { x: 0, y: 0 },
      { x: 199, y: 0 },
      { x: 199, y: 219 },
      { x: 0, y: 219 },
    ]
    const hoja = buscarHoja(mesonConHoja(200, 220, hasta))
    expect(hoja?.tocaElBorde).toBe(true)
    expect(hojaConfiable(hoja)).toBe(false)
  })

  it('una mancha con forma rara no se toma por hoja', () => {
    const triangulo: Esquinas = [
      { x: 100, y: 20 },
      { x: 101, y: 20 },
      { x: 180, y: 200 },
      { x: 20, y: 200 },
    ]
    expect(hojaConfiable(buscarHoja(mesonConHoja(200, 220, triangulo, false)))).toBe(false)
  })
})

describe('enderezar', () => {
  it('la homografía lleva las esquinas del rectángulo a las de la foto', () => {
    const h = homografia(TORCIDA, 100, 140)
    const llevar = (x: number, y: number) => {
      const w = h[6] * x + h[7] * y + h[8]
      return { x: (h[0] * x + h[1] * y + h[2]) / w, y: (h[3] * x + h[4] * y + h[5]) / w }
    }
    const destino = [llevar(0, 0), llevar(100, 0), llevar(100, 140), llevar(0, 140)]
    destino.forEach((p, i) => {
      expect(cerca(p.x, TORCIDA[i].x, 1e-6)).toBe(true)
      expect(cerca(p.y, TORCIDA[i].y, 1e-6)).toBe(true)
    })
  })

  it('deja solo papel: sin el mesón oscuro alrededor', () => {
    const foto = mesonConHoja(200, 220, TORCIDA, false)
    const hoja = buscarHoja(foto)
    if (hoja === null) throw new Error('no encontró la hoja')
    const derecha = enderezar(foto, hoja.esquinas, 90, 120)
    const oscuros = [...derecha.datos].filter((v) => v < 120).length
    expect(oscuros / derecha.datos.length).toBeLessThan(0.03)
  })
})

describe('lo que se revisa en el celular', () => {
  it('Otsu separa el papel del mesón', () => {
    const umbral = umbralDeOtsu(mesonConHoja(200, 220, DERECHA).datos)
    expect(umbral).toBeGreaterThan(40)
    expect(umbral).toBeLessThan(225)
  })

  it('una foto con letra nítida pasa, una pareja (movida) no', () => {
    const nitida = mesonConHoja(200, 220, DERECHA)
    const pareja = { ancho: 200, alto: 220, datos: new Uint8ClampedArray(200 * 220).fill(200) }
    expect(nitidez(nitida)).toBeGreaterThan(NITIDEZ_MINIMA)
    expect(nitidez(pareja)).toBeLessThan(NITIDEZ_MINIMA)
    expect(revisarLaFoto(buscarHoja(nitida), nitida, nitida, 1)).toEqual({ hojaEntera: true, nitida: true, conLuz: true })
  })

  it('la nitidez se mide sobre la hoja: el mesón parejo alrededor no la baja', () => {
    // Una hoja chica y nítida en medio de mucho mesón liso.
    const lejos: Esquinas = [
      { x: 60, y: 60 },
      { x: 140, y: 60 },
      { x: 140, y: 170 },
      { x: 60, y: 170 },
    ]
    const foto = mesonConHoja(200, 220, lejos)
    expect(nitidezDeLaHoja(foto, buscarHoja(foto), 1)).toBeGreaterThan(nitidez(foto))
    expect(nitidezDeLaHoja(foto, buscarHoja(foto), 1)).toBeGreaterThan(NITIDEZ_MINIMA)
  })

  it('una foto borrosa no pasa aunque la hoja se vea', () => {
    const foto = mesonConHoja(200, 220, DERECHA)
    // Cuatro pasadas de promedio 5x5: la letra se corre como en una foto movida.
    let borrosa = foto.datos
    for (let pasada = 0; pasada < 4; pasada += 1) {
      const antes = borrosa
      borrosa = new Uint8ClampedArray(antes.length)
      for (let y = 0; y < 220; y += 1) {
        for (let x = 0; x < 200; x += 1) {
          let suma = 0
          for (let dy = -2; dy <= 2; dy += 1)
            for (let dx = -2; dx <= 2; dx += 1)
              suma += antes[Math.min(219, Math.max(0, y + dy)) * 200 + Math.min(199, Math.max(0, x + dx))]
          borrosa[y * 200 + x] = suma / 25
        }
      }
    }
    const movida = { ancho: 200, alto: 220, datos: borrosa }
    expect(revisarLaFoto(buscarHoja(movida), movida, movida, 1).nitida).toBe(false)
  })

  it('la cámara la saca sola aunque la hoja llegue al borde, pero no si se ve chica', () => {
    const hasta: Esquinas = [
      { x: 0, y: 0 },
      { x: 199, y: 0 },
      { x: 199, y: 219 },
      { x: 0, y: 219 },
    ]
    expect(listaParaSacar(buscarHoja(mesonConHoja(200, 220, hasta)))).toBe(true)
    const chica: Esquinas = [
      { x: 90, y: 100 },
      { x: 110, y: 100 },
      { x: 110, y: 125 },
      { x: 90, y: 125 },
    ]
    expect(listaParaSacar(buscarHoja(mesonConHoja(200, 220, chica)))).toBe(false)
    expect(listaParaSacar(null)).toBe(false)
  })

  it('mide cuánto se movió entre dos cuadros', () => {
    const a = mesonConHoja(200, 220, DERECHA)
    expect(cuantoSeMovio(a, a)).toBe(0)
    expect(cuantoSeMovio(a, mesonConHoja(200, 220, TORCIDA))).toBeGreaterThan(5)
  })

  it('estira el contraste: el papel queda blanco y la tinta negra', () => {
    const gris = { ancho: 10, alto: 10, datos: new Uint8ClampedArray(100).map((_, i) => (i < 5 ? 80 : 180)) }
    const estirada = estirarContraste(gris)
    expect(estirada.datos[0]).toBe(0)
    expect(estirada.datos[99]).toBe(255)
  })

  it('las dos mitades se traslapan al medio', () => {
    const gris = { ancho: 2, alto: 100, datos: new Uint8ClampedArray(200).map((_, i) => Math.floor(i / 2)) }
    const arriba = franja(gris, 0, 0.55)
    const abajo = franja(gris, 0.45, 1)
    expect(arriba.alto).toBe(55)
    expect(abajo.alto).toBe(55)
    expect(abajo.datos[0]).toBe(45)
  })

  it('pasa RGBA a grises', () => {
    const rgba = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 255])
    expect([...aGrises(rgba, 2, 1).datos]).toEqual([255, 0])
  })
})
