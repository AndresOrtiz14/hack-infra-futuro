import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { Producto } from '../api/productos'

vi.mock('../api/productos', () => ({ productosApi: { juntar: () => Promise.resolve({}) } }))

function producto(id: string, nombre: string, extra: Partial<Producto> = {}): Producto {
  return { id, nombre, codigo: null, precio: 990, costo: null, tasaIva: '19', unidad: 'un', stockMinimo: 0, activo: true, ...extra }
}

async function dibujar(productos: Producto[]): Promise<string> {
  const { VincularProductos } = await import('./VincularProductos')
  return renderToStaticMarkup(
    createElement(VincularProductos, { productos, stock: null, onClose: () => {}, onVinculado: () => {} }),
  )
}

/**
 * VINCULAR PRODUCTOS, DIBUJADO DE VERDAD: primero los grupos sugeridos, cada
 * uno con su botón, y siempre la salida de elegir a mano.
 */
describe('Vincular productos', () => {
  it('muestra los grupos sugeridos con lo que trae cada uno', async () => {
    const html = await dibujar([
      producto('lata', 'Cerveza Cristal lata 350 cc'),
      producto('six', 'Cristal six pack lata'),
      producto('caja', 'Cristal caja 24 latas'),
      producto('coca', 'Coca Cola 1,5 L'),
      producto('coca6', 'Coca Cola 1,5 L pack 6'),
      producto('viejo', 'Coca Cola 1,5 L pack 12', { activo: false }),
    ])
    expect(html).toContain('Cerveza Cristal lata 350 cc')
    expect(html).toContain('Lata suelta · Six pack (trae 6) · Caja (trae 24)')
    expect(html).toContain('Unidad · Pack (trae 6)')
    expect(html).not.toContain('pack 12')
    expect(html.match(/Revisar y vincular/g)).toHaveLength(2)
    expect(html).toContain('2 grupos encontrados. Ninguno se junta sin que lo revises.')
    expect(html).toContain('Elegir a mano')
  })

  it('sin grupos lo dice, y deja elegir a mano', async () => {
    const html = await dibujar([producto('pan', 'Pan amasado')])
    expect(html).toContain('No encontramos productos que parezcan el mismo en distintos tamaños.')
    expect(html).toContain('Elegir a mano')
    expect(html).not.toContain('Revisar y vincular')
  })
})
