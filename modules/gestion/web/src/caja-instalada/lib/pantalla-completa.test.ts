import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { BotonDePantallaCompleta } from '../components/BotonDePantallaCompleta'
import { contextoDelEsc, escSaleDePantallaCompleta } from './pantalla-completa'
import { LISTA_DE_TECLAS, TECLAS } from './teclas'

const sinCuadro = { querySelector: () => null }
const conCuadro = { querySelector: (s: string) => (s === '[aria-modal="true"]' ? ({} as Element) : null) }
const campo = (valor: string, extra: Partial<{ type: string; enFormulario: boolean; tagName: string }> = {}) => ({
  tagName: extra.tagName ?? 'INPUT',
  type: extra.type ?? 'text',
  value: valor,
  closest: (s: string) => (s === 'form' && extra.enFormulario ? ({} as Element) : null),
})

describe('Esc en pantalla completa', () => {
  it('SALE cuando no hay nada abierto ni escrito: el buscador vacío de Vender', () => {
    expect(escSaleDePantallaCompleta(contextoDelEsc(campo('') as unknown as EventTarget, sinCuadro))).toBe(true)
    // Con el foco en la página, fuera de todo campo.
    expect(escSaleDePantallaCompleta(contextoDelEsc(null, sinCuadro))).toBe(true)
  })

  it('CON UN CUADRO ABIERTO (cobrar, el descuento) Esc es del cuadro: vuelve a la venta y no sale', () => {
    expect(escSaleDePantallaCompleta(contextoDelEsc(campo('') as unknown as EventTarget, conCuadro))).toBe(false)
  })

  it('CON ALGO ESCRITO Esc lo borra primero; la siguiente vez sale', () => {
    expect(escSaleDePantallaCompleta(contextoDelEsc(campo('pan') as unknown as EventTarget, sinCuadro))).toBe(false)
    expect(
      escSaleDePantallaCompleta(contextoDelEsc(campo('nota', { tagName: 'TEXTAREA', type: '' }) as unknown as EventTarget, sinCuadro)),
    ).toBe(false)
  })

  it('EN UN FORMULARIO (los de Stock) Esc vuelve y no sale', () => {
    expect(
      escSaleDePantallaCompleta(contextoDelEsc(campo('', { enFormulario: true }) as unknown as EventTarget, sinCuadro)),
    ).toBe(false)
  })

  it('una casilla marcada no cuenta como algo escrito', () => {
    expect(escSaleDePantallaCompleta(contextoDelEsc(campo('on', { type: 'checkbox' }) as unknown as EventTarget, sinCuadro))).toBe(
      true,
    )
  })
})

describe('el botón de pantalla completa', () => {
  const dibujar = (activa: boolean, delPrograma: boolean) =>
    renderToStaticMarkup(createElement(BotonDePantallaCompleta, { activa, delPrograma, alternar: () => {} })).replace(
      /<!-- -->/g,
      '',
    )

  it('afuera dice "Pantalla completa" y, en el programa, que F11 hace lo mismo', () => {
    expect(dibujar(false, true)).toContain('Pantalla completa')
    expect(dibujar(false, true)).toContain('>F11</span>')
  })

  it('en el navegador no promete F11: ahí esa tecla es del navegador', () => {
    expect(dibujar(false, false)).not.toContain('F11')
  })

  it('adentro dice cómo salir: el botón y Esc', () => {
    const html = dibujar(true, true)
    expect(html).toContain('Salir de pantalla completa')
    expect(html).toContain('>Esc</span>')
  })
})

describe('las teclas de la pantalla completa', () => {
  it('F11 no le quita la tecla a nada de la caja', () => {
    const otras = Object.entries(TECLAS).filter(([que]) => que !== 'pantallaCompleta').map(([, t]) => t)
    expect(otras).not.toContain(TECLAS.pantallaCompleta)
  })

  it('están en la lista de "Teclas"', () => {
    const grupo = LISTA_DE_TECLAS.find((g) => g.grupo === 'Pantalla completa')
    expect(grupo?.filas.map(([t]) => t)).toEqual(['F11', 'Esc'])
  })
})
