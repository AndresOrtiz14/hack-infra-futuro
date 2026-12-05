import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { VISTAS_DE_REPARTO } from '../lib/vistas-de-graficos'
import { GraficoDeBarras, GraficoDeLinea, GraficoDeRueda, SelectorDeVista } from './graficos'

const limpio = (html: string) => html.replace(/<!-- -->/g, '')

describe('la rueda', () => {
  const partes = [
    { etiqueta: 'Pan', proporcion: 0.5, valor: '50%' },
    { etiqueta: 'Leche', proporcion: 0.3, valor: '30%' },
    { etiqueta: 'Otros', proporcion: 0.2, valor: '20%', esResto: true },
  ]

  it('dibuja una porción por parte, con su leyenda y lo que dice para el lector de pantalla', () => {
    const html = limpio(renderToStaticMarkup(createElement(GraficoDeRueda, { partes })))
    expect(html.match(/<path /g)).toHaveLength(3)
    expect(html).toContain('>Pan</span>')
    expect(html).toContain('>Leche</span>')
    expect(html).toContain('aria-label="Pan: 50%, Leche: 30%, Otros: 20%"')
  })

  it('el resto va en gris y el azul queda para lo que tiene nombre', () => {
    const html = renderToStaticMarkup(createElement(GraficoDeRueda, { partes }))
    expect(html.match(/fill-acento/g)).toHaveLength(2)
    expect(html.match(/fill-grisclaro/g)).toHaveLength(1)
  })

  it('con centro, escribe el total adentro', () => {
    const html = limpio(
      renderToStaticMarkup(createElement(GraficoDeRueda, { partes, centro: { valor: '120 mil', etiqueta: 'vendido' } })),
    )
    expect(html).toContain('>120 mil</span>')
    expect(html).toContain('>vendido</span>')
  })

  it('la nota (el porcentaje cuando el valor es plata) va al lado del valor', () => {
    const html = limpio(
      renderToStaticMarkup(createElement(GraficoDeRueda, { partes: [{ etiqueta: 'Ana', proporcion: 1, valor: '1.000', nota: '100%' }] })),
    )
    expect(html).toContain('>1.000</span>')
    expect(html).toContain('>100%</span>')
  })
})

describe('la línea', () => {
  const datos = [
    { label: 'lun', valor: 1000 },
    { label: 'mar', valor: 3000 },
    { label: 'hoy', valor: 2000, esActual: true },
  ]

  it('usa las mismas etiquetas que las barras, para que cambiar de vista no mueva nada', () => {
    const html = limpio(renderToStaticMarkup(createElement(GraficoDeLinea, { datos })))
    for (const l of ['lun', 'mar', 'hoy']) expect(html).toContain(`>${l}</span>`)
  })

  it('escribe el valor del período actual y el del más alto', () => {
    const formato = (v: number) => `${v} pesos`
    const html = limpio(renderToStaticMarkup(createElement(GraficoDeLinea, { datos, formato })))
    expect(html).toContain('2000 pesos')
    expect(html).toContain('3000 pesos')
  })

  it('CON UN SOLO PUNTO no hay línea de borde a borde: solo el punto y su monto', () => {
    // Una sola hora con ventas, estirada de borde a borde, se leía como "vendió lo mismo todo el día".
    const html = limpio(renderToStaticMarkup(createElement(GraficoDeLinea, { datos: [{ label: '21', valor: 33000 }], formato: (v: number) => `${v} pesos` })))
    expect(html).not.toMatch(/<path d="M/)
    expect(html).toContain('33000 pesos')
  })

  it('sin ventas no se cae', () => {
    expect(() => renderToStaticMarkup(createElement(GraficoDeLinea, { datos: [] }))).not.toThrow()
  })
})

describe('la línea de los últimos 7 días, en la ficha de las ventas de hoy', () => {
  const dia = (label: string, valor: number, esActual = false) => ({ label, valor, esActual })
  const formato = (v: number) => `${v} pesos`
  const dibujar = (datos: ReturnType<typeof dia>[]) =>
    limpio(renderToStaticMarkup(createElement(GraficoDeLinea, { datos, alto: 84, formato, soloLosDestacados: true })))

  it('DICE EL DÍA DE CADA PUNTO: era una raya sola y no se entendía qué mostraba', () => {
    const html = dibujar([dia('jue', 0), dia('vie', 0), dia('sáb', 0), dia('dom', 0), dia('lun', 0), dia('mar', 33000), dia('hoy', 0, true)])
    for (const l of ['jue', 'vie', 'sáb', 'dom', 'lun', 'mar', 'hoy']) expect(html).toContain(`>${l}</span>`)
    expect(html).toContain('33000 pesos')
  })

  it('EN ESPACIO ANGOSTO escribe solo el monto de hoy y el del día más fuerte: siete montos se pisaban', () => {
    const html = dibujar([dia('jue', 1000), dia('vie', 2000), dia('sáb', 9000), dia('dom', 3000), dia('lun', 4000), dia('mar', 5000), dia('hoy', 6000, true)])
    expect(html).toContain('9000 pesos')
    expect(html).toContain('6000 pesos')
    for (const otro of ['1000 pesos', '2000 pesos', '3000 pesos', '4000 pesos', '5000 pesos']) expect(html).not.toContain(otro)
  })

  it('LOS DÍAS QUE NO LLEGAN muestran su nombre pero no tienen punto: un cero diría que no se vendió', () => {
    const futuro = (label: string) => ({ label, valor: 0, sinDato: true })
    const html = limpio(
      renderToStaticMarkup(
        createElement(GraficoDeLinea, {
          datos: [dia('lun', 1000), dia('mar', 33000), dia('hoy', 5000, true), futuro('jue'), futuro('vie'), futuro('sáb'), futuro('dom')],
          alto: 84,
          formato,
          soloLosDestacados: true,
        }),
      ),
    )
    for (const l of ['lun', 'mar', 'hoy', 'jue', 'vie', 'sáb', 'dom']) expect(html).toContain(`>${l}</span>`)
    // Tres puntos, uno por día que ya pasó: lun, mar y hoy.
    expect(html.match(/rounded-full/g)).toHaveLength(3)
    // La línea termina en hoy: no sigue hasta el borde derecho.
    expect(html).not.toMatch(/<path d="[^"]*L?100 [\d.]+"/)
  })

  it('el trazo no se recorta en el borde: el cero cae abajo de todo', () => {
    const html = dibujar([dia('lun', 0), dia('hoy', 0, true)])
    expect(html).toContain('overflow-visible')
  })
})

describe('los montos de las barras', () => {
  const formato = (v: number) => `${v} pesos`
  const dibujar = (datos: { label: string; valor: number; esActual?: boolean }[]) =>
    limpio(renderToStaticMarkup(createElement(GraficoDeBarras, { datos, formato })))

  it('SE ESCRIBEN ENTEROS aunque no quepan en la columna: cortados ("$33…") no decían nada', () => {
    const html = dibujar([{ label: '20', valor: 0 }, { label: '21', valor: 32960, esActual: true }, { label: '22', valor: 0 }])
    expect(html).toContain('32960 pesos')
    expect(html).toContain('whitespace-nowrap')
    expect(html).not.toMatch(/truncate[^"]*font-mono/)
  })

  it('CON MÁS DE SIETE COLUMNAS van solo el más alto y el actual, para que no se pisen', () => {
    const horas = [9, 10, 11, 12, 13, 14, 15, 16].map((h) => ({ label: String(h), valor: h * 1000, esActual: h === 12 }))
    const html = dibujar(horas)
    expect(html).toContain('16000 pesos')
    expect(html).toContain('12000 pesos')
    for (const otro of [9000, 10000, 11000, 13000, 14000, 15000]) expect(html).not.toContain(`${otro} pesos`)
  })

  it('con siete o menos, todos', () => {
    const semana = ['lun', 'mar', 'mié'].map((label, i) => ({ label, valor: (i + 1) * 1000 }))
    const html = dibujar(semana)
    for (const v of [1000, 2000, 3000]) expect(html).toContain(`${v} pesos`)
  })
})

describe('las barras de la semana de lunes a domingo', () => {
  it('LOS DÍAS QUE NO LLEGAN no tienen barra, solo su nombre: un cero diría que no se vendió', () => {
    const html = limpio(
      renderToStaticMarkup(
        createElement(GraficoDeBarras, {
          datos: [
            { label: 'lun', valor: 1000 },
            { label: 'mar', valor: 33000 },
            { label: 'hoy', valor: 0, esActual: true },
            ...['jue', 'vie', 'sáb', 'dom'].map((label) => ({ label, valor: 0, sinDato: true })),
          ],
          formato: (v: number) => `${v} pesos`,
        }),
      ),
    )
    for (const l of ['lun', 'mar', 'hoy', 'jue', 'vie', 'sáb', 'dom']) expect(html).toContain(`>${l}</span>`)
    // Tres barras: lun, mar y hoy.
    expect(html.match(/rounded-t/g)).toHaveLength(3)
    expect(html.match(/text-grisclaro\/50/g)).toHaveLength(4)
  })
})

describe('el selector de vista', () => {
  it('marca la elegida y dice qué elige', () => {
    const html = renderToStaticMarkup(
      createElement(SelectorDeVista, { opciones: VISTAS_DE_REPARTO, valor: 'rueda', onCambio: () => {}, etiqueta: 'Ver como' }),
    )
    expect(html).toContain('role="group"')
    expect(html).toContain('aria-label="Ver como"')
    expect(html).toMatch(/aria-pressed="false"[^>]*>Barras/)
    expect(html).toMatch(/aria-pressed="true"[^>]*>Rueda/)
  })
})
