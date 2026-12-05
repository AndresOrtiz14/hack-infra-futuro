import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { EL_DIA, ENLACE_DEL_RESTAURANT, ENLACE_PARA_ESCRIBIR, LO_QUE_TRAE, PRECIO_DEL_RESTAURANT, textosDeRestaurantes } from '../lib/restaurantes'
import { CORREO_DE_SOPORTE } from '../lib/soporte'
import { Restaurantes } from './Restaurantes'

/**
 * LA PÁGINA PARA RESTAURANTES: lo que dice tiene que ser cierto hoy en el
 * sistema de restaurant, y se tiene que leer como el resto de la vitrina.
 */
const html = () => renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Restaurantes))).replace(/<!-- -->/g, '')

describe('los textos de la página para restaurantes', () => {
  const textos = textosDeRestaurantes()

  it('sin guiones largos ni rayas', () => {
    expect(textos.filter((t) => /[—–]|\s-\s/.test(t))).toEqual([])
  })

  it('no prometen la boleta electrónica ni el SII: en el restaurant sigue simulada hasta certificarla', () => {
    expect(textos.filter((t) => /boleta|factura|\bSII\b/i.test(t))).toEqual([])
  })

  it('no nombran las máquinas de tarjetas, que están a medio probar', () => {
    expect(textos.filter((t) => /mercado pago|tuu|point/i.test(t))).toEqual([])
  })

  it('de las apps de delivery nombran solo Uber Eats', () => {
    expect(textos.filter((t) => /pedidosya|rappi/i.test(t))).toEqual([])
    expect(textos.some((t) => /Uber Eats/.test(t))).toBe(true)
  })
})

describe('la página dibujada', () => {
  it('las secciones van en el orden de la M5 (03-11-2026)', () => {
    const anclas = [...html().matchAll(/<section id="([^"]+)"/g)].map(([, id]) => id)
    expect(anclas).toEqual(['lo-que-trae', 'el-dia', 'equipos', 'precio', 'nosotros', 'preguntas', 'contacto'])
    expect(html()).toContain('href="#el-dia"')
  })

  it('lleva la barra de la portada, con Rubros marcado: el restaurant es un rubro más (24-11-2026)', () => {
    const barra = /<header[^>]*>(.*?)<\/header>/s.exec(html())![1]
    const nav = /<nav aria-label="Principal"[^>]*>(.*?)<\/nav>/s.exec(barra)![1]
    const entradas = [...nav.matchAll(/<(?:a|button)[^>]*>([^<]+)/g)].map((m) => m[1].trim())
    expect(entradas).toEqual(['Producto', 'Rubros', 'Precios', 'Guías', 'Convenios', 'Quiénes somos'])
    const rubros = /<button[^>]*aria-controls="menu-rubros"[^>]*>/.exec(nav)![0]
    expect(rubros).toContain('shadow-[inset')
    expect(nav).toContain('href="/precios"')
    expect(barra).toContain(`href="${ENLACE_DEL_RESTAURANT}"`)
    expect(barra).not.toContain('Prueba gratis')
  })

  it('termina con el pie de la portada', () => {
    const pie = /<footer[^>]*>(.*?)<\/footer>/s.exec(html())![1]
    expect(pie).toContain('Descargar la caja')
    expect(pie).toContain('href="/rubros"')
    expect(pie).toContain('href="/sistema-para-restaurantes"')
  })

  it('cada momento del día sale con su hora, y cada parte de la comanda con todo lo que trae', () => {
    for (const m of EL_DIA) {
      expect(html()).toContain(m.hora)
      expect(html()).toContain(m.titulo)
    }
    for (const bloque of LO_QUE_TRAE) {
      expect(html()).toContain(`${bloque.parte}</h3>`)
      for (const cosa of bloque.cosas) expect(html(), cosa).toContain(cosa)
    }
  })

  it('el contacto es el correo, sin ningún teléfono publicado', () => {
    expect(html()).toContain(CORREO_DE_SOPORTE)
    expect(html()).not.toContain('tel:')
    expect(html()).not.toContain('9731')
  })

  it('crear un restaurant lleva al sistema de restaurant', () => {
    expect(ENLACE_DEL_RESTAURANT).toMatch(/^https:\/\//)
    expect(html().match(new RegExp(`href="${ENLACE_DEL_RESTAURANT}"`, 'g'))?.length).toBeGreaterThanOrEqual(3)
  })

  it('el precio sale con el IVA incluido y sin comisión; sin precio decidido, no inventa uno', () => {
    expect(ENLACE_PARA_ESCRIBIR).toBe(`mailto:${CORREO_DE_SOPORTE}?subject=HiGestio%20para%20mi%20restaurant`)
    expect(html()).not.toMatch(/\[PRECIO\]/)
    if (PRECIO_DEL_RESTAURANT === null) {
      expect(html()).toContain('Pedir el precio')
    } else {
      expect(PRECIO_DEL_RESTAURANT).toBe(49_990)
      expect(html()).toContain('$49.990')
      expect(html()).toContain('al mes por local, IVA incluido')
      expect(html()).toContain('Sin comisión sobre lo que vendes')
      expect(html()).not.toContain('Pedir el precio')
    }
  })
})
