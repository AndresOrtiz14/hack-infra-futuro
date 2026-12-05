import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { INSTALADORES, PASOS_PARA_INSTALAR, sistemaDelVisitante, textosDeDescargar } from '../lib/descargar'
import { Descargar } from './Descargar'

/**
 * LA PÁGINA PARA DESCARGAR LA CAJA: los enlaces tienen que bajar el programa
 * de verdad, y cada computador tiene que ver su botón.
 */
const html = () => renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Descargar))).replace(/<!-- -->/g, '')

const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36'
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36'

describe('sistemaDelVisitante', () => {
  it('reconoce Windows y Mac', () => {
    expect(sistemaDelVisitante(WINDOWS)).toBe('windows')
    expect(sistemaDelVisitante(MAC)).toBe('mac')
  })

  it('en un celular no ofrece nada que instalar, tampoco en el iPad que dice ser un Mac', () => {
    expect(sistemaDelVisitante(IPHONE)).toBeNull()
    expect(sistemaDelVisitante(ANDROID)).toBeNull()
    expect(sistemaDelVisitante(MAC, 5)).toBeNull()
  })

  it('si no lo reconoce, Windows: es lo que tienen casi todas las cajas', () => {
    expect(sistemaDelVisitante('Mozilla/5.0 (X11; Linux x86_64)')).toBe('windows')
  })
})

describe('los textos', () => {
  it('sin guiones largos ni rayas', () => {
    expect(textosDeDescargar().filter((t) => /[—–]|\s-\s/.test(t))).toEqual([])
  })

  it('de tú, nunca de vos', () => {
    expect(textosDeDescargar().filter((t) => /\b(tenés|descargá|abrí|entrá|podés)\b/i.test(t))).toEqual([])
  })
})

describe('la página dibujada', () => {
  it('bajan la última versión del repo público, cada una con su nombre fijo', () => {
    expect(INSTALADORES.windows.enlace).toBe('https://github.com/HiGestioSaaS/higestio-caja/releases/latest/download/HiGestio-Caja.exe')
    expect(INSTALADORES.mac.enlace).toBe('https://github.com/HiGestioSaaS/higestio-caja/releases/latest/download/HiGestio-Caja.dmg')
  })

  it('antes de saber el computador, el botón grande es el de Windows y el Mac queda en chico', () => {
    expect(html()).toContain(`href="${INSTALADORES.windows.enlace}"`)
    expect(html()).toContain('Descargar para Windows')
    expect(html()).toContain(`href="${INSTALADORES.mac.enlace}"`)
    expect(html()).toContain('¿Tienes Mac? Descárgalo para Mac')
  })

  it('trae la caja de verdad y los tres pasos para instalarla', () => {
    expect(html()).toContain('src="/vitrina/caja-instalada.webp"')
    for (const p of PASOS_PARA_INSTALAR) expect(html()).toContain(p.titulo)
  })
})
