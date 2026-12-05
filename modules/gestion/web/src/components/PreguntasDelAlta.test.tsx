import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PreguntaDelAlta, PreguntasDelAlta } from '../api/config'
import { PantallaDePregunta, PantallaDeProductos, PantallaDeResumen } from './PreguntasDelAlta'

/**
 * LAS PANTALLAS DE LAS PREGUNTAS, DIBUJADAS: lo que ve la persona en cada una,
 * sin navegador. Lo que importa es lo marcado, el aviso del plan y que
 * "Atrás" esté siempre.
 */

const VENCIMIENTOS: PreguntaDelAlta = {
  clave: 'vencimientos',
  texto: '¿Se te vencen productos, como lácteos o cecinas?',
  ayuda: 'Te avisa antes de que se pierdan.',
  modulos: ['vencimientos'],
  soloSi: 'stock',
  opciones: null,
}

const nada = () => {}

function pregunta(respuesta: boolean, p: PreguntaDelAlta = VENCIMIENTOS): string {
  return renderToStaticMarkup(
    createElement(PantallaDePregunta, {
      pregunta: p,
      numero: 3,
      de: 14,
      respuesta,
      alContestar: nada,
      alVolver: nada,
    }),
  )
}

describe('una pregunta', () => {
  it('trae marcado lo que dejó el tipo de negocio, con "Atrás" a mano', () => {
    const html = pregunta(true)
    expect(html).toContain('Pregunta 3 de 14')
    expect(html).toMatch(/<button type="button" aria-pressed="true"[^>]*>Sí<\/button>/)
    expect(html).toMatch(/<button type="button" aria-pressed="false"[^>]*>No<\/button>/)
    expect(html).toContain('>Atrás</button>')
  })

  /**
   * EL BOTÓN AZUL NO SALTA ENTRE SÍ Y NO (#167 de la lista del 29-11): los dos
   * botones se ven iguales sea cual sea la respuesta sugerida, y la sugerencia
   * se dice en letra chica.
   */
  it('Sí y No se ven iguales, venga marcado lo que venga, y lo sugerido se dice aparte', () => {
    for (const respuesta of [true, false]) {
      const html = pregunta(respuesta)
      const clases = [...html.matchAll(/<button type="button" aria-pressed="(?:true|false)" class="([^"]*)">(?:Sí|No)<\/button>/g)].map((m) => m[1])
      expect(clases).toHaveLength(2)
      expect(clases[0]).toBe(clases[1])
      expect(clases[0]).not.toContain('bg-acento')
      expect(html).toContain(`Lo más común en tu tipo de negocio: ${respuesta ? 'Sí' : 'No'}.`)
    }
  })

  it('ninguna respuesta avisa de otro plan: hay uno solo', () => {
    for (const respuesta of [true, false]) {
      expect(pregunta(respuesta)).not.toMatch(/Esto viene en el plan|no se enciende|pyme/i)
    }
  })

  it('la de los locales dice Uno y Más de uno', () => {
    const html = pregunta(false, {
      ...VENCIMIENTOS,
      clave: 'variosLocales',
      texto: '¿Cuántos locales tienes?',
      opciones: { si: 'Más de uno', no: 'Uno' },
    })
    expect(html).toContain('>Más de uno</button>')
    expect(html).toContain('>Uno</button>')
  })
})

it('cargar productos ofrece hacerlo uno mismo o subir un Excel, y no "ya cargados"', () => {
  const html = renderToStaticMarkup(createElement(PantallaDeProductos, { eleccion: 'yo', alElegir: nada, alVolver: nada }))
  expect(html).toContain('Los cargo yo, de a uno')
  expect(html).toContain('Tengo un Excel con mis productos')
  expect(html).not.toContain('ya cargados')
})

describe('el resumen', () => {
  const DATOS: PreguntasDelAlta = {
    preguntas: [
      { clave: 'stock', texto: '¿Stock?', ayuda: null, modulos: ['inventario'], soloSi: null, opciones: null },
      VENCIMIENTOS,
    ],
    tipos: [],
    siempre: ['ventas'],
    modulos: {
      ventas: { nombre: 'Ventas', requiere: [] },
      inventario: { nombre: 'Stock', requiere: [] },
      vencimientos: { nombre: 'Vencimientos', requiere: ['inventario'] },
    },
    seEnciendenDespues: {},
  }

  function resumen(error: string | null = null, respuestas: Record<string, boolean> = { stock: true, vencimientos: true }): string {
    return renderToStaticMarkup(
      createElement(PantallaDeResumen, {
        datos: DATOS,
        tipo: { codigo: 'almacen', nombre: 'Almacén, minimarket o verdulería', rubro: 'almacen', marcadas: {}, noSePregunta: [] },
        respuestas,
        creando: false,
        error,
        alCambiar: nada,
        alCrear: nada,
        alCorregirDatos: nada,
        alVolver: nada,
      }),
    )
  }

  it('dice lo que viene siempre y lo que encendió, antes de crear, sin marcas de plan', () => {
    const html = resumen()
    expect(html).toContain('Así queda tu negocio')
    expect(html).toContain('Viene siempre')
    expect(html).toContain('Encendiste')
    expect(html).toContain('<li>Stock</li>')
    expect(html).toContain('<li>Vencimientos</li>')
    expect(html).not.toMatch(/Viene en el plan|pyme/i)
    expect(html).toContain('Ver todas las preguntas')
    expect(html).toContain('Crear mi negocio')
  })

  it('al que dijo que tiene más de un local le dice que parte con uno y cómo sumar', () => {
    const html = resumen(null, { stock: true, variosLocales: true })
    expect(html).toContain('Partes con 1 local')
    expect(html).toContain('contacto@higestio.com')
    expect(resumen()).not.toContain('Partes con 1 local')
  })

  it('si el servidor rechaza, deja volver a corregir los datos', () => {
    expect(resumen('Esa dirección ya está en uso')).toContain('Corregir mis datos')
  })
})
