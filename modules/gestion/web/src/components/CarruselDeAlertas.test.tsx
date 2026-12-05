import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import type { Alerta } from '../lib/alertas-del-negocio'
import { CarruselDeAlertas } from './CarruselDeAlertas'

const dibujar = (alertas: Alerta[]) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, createElement(CarruselDeAlertas, { alertas }))).replace(/<!-- -->/g, '')

const alerta = (id: string, nivel: Alerta['nivel'], titulo: string): Alerta => ({
  id,
  nivel,
  titulo,
  detalle: `Detalle de ${titulo}`,
  accion: { texto: 'Ver', a: `/${id}` },
})

describe('el carrusel de alertas del Resumen', () => {
  it('sin alertas no dibuja nada', () => {
    expect(dibujar([])).toBe('')
  })

  it('con una sola es un aviso: sin flechas, sin puntos y sin "1 de 1"', () => {
    const html = dibujar([alerta('caja-abierta', 'urgente', 'La caja quedó abierta')])
    expect(html).toContain('La caja quedó abierta')
    expect(html).toContain('Urgente')
    expect(html).toContain('href="/caja-abierta"')
    expect(html).not.toContain('Alerta siguiente')
    expect(html).not.toContain('1 de 1')
  })

  it('con varias muestra la primera, cuántas son y cómo pasar a las otras', () => {
    const html = dibujar([
      alerta('caja-abierta', 'urgente', 'La caja quedó abierta'),
      alerta('stock-bajo', 'atencion', 'Falta reponer 2 productos'),
      alerta('fiado-tope', 'atencion', 'Luis pasó su tope'),
    ])
    expect(html).toContain('La caja quedó abierta')
    expect(html).not.toContain('Falta reponer 2 productos</p>')
    expect(html).toContain('1 de 3')
    expect(html).toContain('aria-label="Alerta anterior"')
    expect(html).toContain('aria-label="Alerta siguiente"')
    // Un punto por alerta, que dice a cuál lleva.
    expect(html).toContain('aria-label="Alerta 2: Falta reponer 2 productos"')
    expect(html).toContain('aria-label="Alerta 3: Luis pasó su tope"')
    // Sin botón de pausa: se queda quieta sola con el mouse encima o el foco adentro.
    expect(html).not.toContain('Pausar')
  })

  it('EL RELOJ ES LA LÍNEA DE ABAJO: se congela y sigue, no se reinicia', () => {
    // La cuenta para pasar a la siguiente es la animación de la línea: se pausa (no se borra) con el
    // mouse encima, así al salir sigue desde donde iba.
    const varias = dibujar([alerta('a', 'urgente', 'Una'), alerta('b', 'atencion', 'Otra')])
    expect(varias).toContain('animation-name:gestio-llenar')
    expect(varias).toContain('animation-play-state:running')
    // Con una sola no hay a qué pasar: no hay línea.
    expect(dibujar([alerta('a', 'urgente', 'Una')])).not.toContain('gestio-llenar')
  })

  it('las urgentes van en rojo y las de atención en amarillo, con los colores del sistema', () => {
    expect(dibujar([alerta('a', 'urgente', 'Algo urgente')])).toContain('bg-errorbg')
    expect(dibujar([alerta('b', 'atencion', 'Algo para mirar')])).toContain('bg-alertabg')
  })
})
