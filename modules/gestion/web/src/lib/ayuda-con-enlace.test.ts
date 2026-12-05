import { describe, expect, it } from 'vitest'

/**
 * NINGÚN "ESCRÍBENOS" NI "AVÍSANOS" SIN DECIR DÓNDE (PRD del onboarding, O6-CA1).
 *
 * La app pedía que le escribiéramos y no decía a dónde. Este test lee el código
 * de todas las pantallas y busca las dos palabras; cada vez que aparecen, cerca
 * tiene que estar el enlace al correo de ayuda:
 *
 * - en una pantalla, `enlaceDeSoporte(...)` o `<EnlaceDeSoporte>` al lado del
 *   texto;
 * - en un texto plano (un mensaje de error, un texto legal), la dirección
 *   escrita con `CORREO_DE_SOPORTE`, que `TextoConCorreo` dibuja como enlace.
 *
 * Los comentarios no cuentan: los lee el que programa, no el comerciante.
 */

/**
 * LOS TRES QUE REHACEN OTROS PAQUETES DEL ONBOARDING (15-09-2026), y por eso no
 * se arreglan acá: `PlanYConsumoCard.tsx` lo rehace F2 con la pestaña Plan
 * (O3-RF13), y `AyudaSii.tsx` y `PuestaEnMarchaFiscal.tsx` los rehace F3 con la
 * emisión guiada (O5-RF4). Arreglarlos también en este PR haría chocar a los
 * dos en las mismas líneas. Cuando esos PRs estén en `main`, esta lista se
 * vacía y el test los revisa como a todos.
 */
const LOS_REHACE_OTRO_PAQUETE = new Set([
  '/src/components/PlanYConsumoCard.tsx',
  '/src/components/AyudaSii.tsx',
  '/src/components/PuestaEnMarchaFiscal.tsx',
])

const PIDE_QUE_ESCRIBAN = /escr[ií]benos|av[ií]sanos/gi
const CON_ENLACE = /EnlaceDeSoporte|enlaceDeSoporte|CORREO_DE_SOPORTE/
/** Cuántos caracteres a cada lado cuentan como "cerca". Alcanza para una etiqueta con sus clases. */
const CERCA = 240

/**
 * Borra los comentarios dejando espacios en su lugar, para que las posiciones
 * (y los números de línea del reporte) sigan siendo las del archivo.
 */
function sinComentarios(codigo: string): string {
  const enBlanco = (texto: string) => texto.replace(/[^\n]/g, ' ')
  return codigo
    .replace(/\/\*[\s\S]*?\*\//g, enBlanco)
    .replace(/(^|[^:\\])(\/\/[^\n]*)/gm, (_, antes: string, comentario: string) => antes + enBlanco(comentario))
}

/** Cada vez que el código pide que escriban sin el enlace cerca, con su línea. */
function pedidosSinEnlace(codigo: string): string[] {
  const limpio = sinComentarios(codigo)
  const hallazgos: string[] = []
  for (const encontrado of limpio.matchAll(PIDE_QUE_ESCRIBAN)) {
    const donde = encontrado.index ?? 0
    const alrededor = limpio.slice(Math.max(0, donde - CERCA), donde + encontrado[0].length + CERCA)
    if (CON_ENLACE.test(alrededor)) continue
    const linea = limpio.slice(0, donde).split('\n').length
    hallazgos.push(`línea ${linea}: ${codigo.split('\n')[linea - 1].trim()}`)
  }
  return hallazgos
}

const FUENTES = import.meta.glob<string>('/src/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
})

describe('el detector de "escríbenos" sin enlace', () => {
  it('encuentra el que no dice dónde', () => {
    expect(pedidosSinEnlace('<p>Si te queda chico, escríbenos para subirlo.</p>')).toHaveLength(1)
    expect(pedidosSinEnlace("toast('Algo falló, avísanos')")).toHaveLength(1)
  })

  it('deja pasar el que va con su enlace', () => {
    expect(pedidosSinEnlace('<a href={enlaceDeSoporte()}>Escríbenos</a>')).toEqual([])
    expect(pedidosSinEnlace('`si sigue igual, escríbenos a ${CORREO_DE_SOPORTE}.`')).toEqual([])
  })

  it('no mira los comentarios', () => {
    expect(pedidosSinEnlace('// antes decía "avísanos" y no había dónde\nconst x = 1')).toEqual([])
    expect(pedidosSinEnlace('/* escríbenos */ const x = 1')).toEqual([])
  })
})

describe('las pantallas que piden que nos escriban', () => {
  it('leen el código de verdad (si no, el test pasaría sin mirar nada)', () => {
    expect(Object.keys(FUENTES)).toContain('/src/components/AppLayout.tsx')
    expect(Object.keys(FUENTES)).toContain('/src/api/errores.ts')
  })

  it('siempre dicen dónde, con el enlace al correo', () => {
    const sinEnlace = Object.entries(FUENTES)
      .filter(([archivo]) => !archivo.includes('.test.') && !LOS_REHACE_OTRO_PAQUETE.has(archivo))
      .flatMap(([archivo, codigo]) => pedidosSinEnlace(codigo).map((h) => `${archivo} ${h}`))

    expect(sinEnlace).toEqual([])
  })
})
