import { describe, expect, it } from 'vitest'

/**
 * TU NEGOCIO, EN CONFIGURACIÓN: CADA CASILLA CON SU EJEMPLO. Se prueba leyendo
 * el código (como `lib/tema.test.ts` lee App.tsx), porque la tarjeta se dibuja
 * recién cuando llegan los datos del servidor. Antes el RUT, la razón social y
 * la comuna traían "Ej.: …", pero el giro, la dirección y lo del ticket no, y
 * la tarjeta se veía a medias.
 */
const CODIGO = import.meta.glob<string>('/src/pages/Configuracion.tsx', { query: '?raw', import: 'default', eager: true })[
  '/src/pages/Configuracion.tsx'
]
const TU_NEGOCIO = CODIGO.slice(CODIGO.indexOf('<Field label="Facturas como">'), CODIGO.indexOf("'Guardar datos del negocio'"))

describe('Tu negocio, en Configuración', () => {
  it('se encuentra la tarjeta en el código', () => {
    expect(TU_NEGOCIO.length).toBeGreaterThan(1000)
  })

  it('cada casilla escrita a mano trae su ejemplo', () => {
    const casillas = TU_NEGOCIO.match(/<Input\b[\s\S]*?\/>/g) ?? []
    expect(casillas.length).toBeGreaterThan(0)
    for (const casilla of casillas) expect(casilla).toMatch(/placeholder=/)
  })

  it('cada casilla armada con `campo` trae su ejemplo', () => {
    const campos = TU_NEGOCIO.match(/\{campo\('\w+'[\s\S]*?\}\)\}/g) ?? []
    expect(campos.map((c) => /'(\w+)'/.exec(c)?.[1])).toEqual(['giro', 'direccion', 'nombreFantasia', 'telefono', 'mensajePie'])
    for (const c of campos) expect(c).toMatch(/ejemplo: 'Ej\.: [^']+'/)
  })
})
