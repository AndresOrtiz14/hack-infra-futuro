import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { ENLACE_PARA_REUNION, SERVICIOS_DE_EMPRESAS, textosDeEmpresas } from '../lib/empresas'
import { CORREO_DE_SOPORTE } from '../lib/soporte'
import { PROVEEDOR } from '../lib/textos-legales'
import { Empresas } from './Empresas'

/**
 * LA PÁGINA PARA EMPRESAS: lo que dice tiene que ser cierto hoy, y se tiene
 * que leer como el resto de la vitrina.
 */
const html = () => renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Empresas))).replace(/<!-- -->/g, '')

describe('los textos de la página para empresas', () => {
  const textos = textosDeEmpresas()

  it('sin guiones largos ni rayas', () => {
    expect(textos.filter((t) => /[—–]|\s-\s/.test(t))).toEqual([])
  })

  it('no prometen la factura: hoy solo la boleta está certificada ante el SII', () => {
    expect(textos.filter((t) => /factura/i.test(t))).toEqual([])
  })

  it('no le hablan de tú ni de usted a la empresa: van en tercera persona', () => {
    // Los bordes van por letra y no con `\b`, que no reconoce la tilde.
    const SEGUNDA_PERSONA = /(^|[^a-záéíóúñ])(tú|tu|tus|usted|ustedes|su empresa|tienes|puedes|necesitas)([^a-záéíóúñ]|$)/i
    expect(textos.filter((t) => SEGUNDA_PERSONA.test(t))).toEqual([])
  })
})

describe('la página dibujada', () => {
  it('trae las siete secciones con su ancla, para el menú de arriba', () => {
    const anclas = [...html().matchAll(/<section id="([^"]+)"/g)].map(([, id]) => id)
    expect(anclas).toEqual(['empresa', 'servicios', 'seguridad', 'casos', 'como-trabajamos', 'preguntas', 'contacto'])
    for (const id of ['empresa', 'servicios', 'seguridad', 'casos', 'contacto']) expect(html()).toContain(`href="#${id}"`)
  })

  it('la ficha lleva la razón social y el RUT de los términos, no unos escritos a mano', () => {
    expect(html()).toContain(PROVEEDOR.razonSocial.toUpperCase())
    expect(html()).toContain(`RUT ${PROVEEDOR.rut}`)
  })

  it('cada servicio sale con todo lo que incluye', () => {
    for (const servicio of SERVICIOS_DE_EMPRESAS) {
      expect(html()).toContain(servicio.titulo)
      for (const item of servicio.incluye) expect(html(), item).toContain(item)
    }
  })

  it('se pide una reunión por correo, con el asunto puesto, y no se publica ningún teléfono', () => {
    expect(ENLACE_PARA_REUNION).toBe(`mailto:${CORREO_DE_SOPORTE}?subject=Reuni%C3%B3n%20con%20Gestio%20SpA`)
    expect(html()).toContain(`href="${ENLACE_PARA_REUNION}"`)
    expect(html()).not.toContain('tel:')
    expect(html()).not.toContain('9731')
  })
})
