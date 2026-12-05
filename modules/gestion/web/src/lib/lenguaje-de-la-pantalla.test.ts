import { describe, expect, it } from 'vitest'

/**
 * LO QUE LEE EL COMERCIANTE VA EN ESPAÑOL CHILENO: tuteo y "garzón".
 *
 * Se habían colado "decilo acá", "tocalo", "probá de nuevo", "marcalo" y la
 * columna "Mozo". Esto recorre el código de las pantallas, sin los
 * comentarios, buscando las formas del voseo rioplatense y la palabra "mozo"
 * (sin contar nombres de campo como `datos.mozo` o `porMozo`). Los bordes de
 * palabra van con `\p{L}` y no con `\b`, que no toma la "á" como letra.
 * Las pruebas quedan fuera: el comerciante no las lee, y algunas escriben el
 * voseo justamente para comprobar que no aparezca.
 */
const FUENTES = import.meta.glob<string>(['/src/**/*.tsx', '!/src/**/*.test.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

const VOSEO =
  /(?<!\p{L})(tenés|podés|querés|sabés|probá|intentá|revisá|fijate|decilo|tocalo|marcalo|volvé|mirá|avisá|corregí|elegí|cargá|poné|usá|escribí|esperá|hacé|andá|acordate|asegurate|tocá|apretá|elegilo|cargalo)(?!\p{L})/iu
const MOZO = /(?<![\p{L}_.'-])mozos?(?![\p{L}_?:-])/iu

/** El código sin comentarios: los de bloque (también los de JSX) y los de línea. */
function sinComentarios(fuente: string): string {
  return fuente.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')
}

describe('los textos de las pantallas', () => {
  const conProblemas = Object.entries(FUENTES).flatMap(([ruta, fuente]) =>
    sinComentarios(fuente)
      .split('\n')
      .filter((linea) => VOSEO.test(linea) || MOZO.test(linea))
      .map((linea) => `${ruta}: ${linea.trim()}`),
  )

  it('van con tuteo chileno y dicen garzón, no mozo', () => {
    expect(conProblemas).toEqual([])
  })
})
