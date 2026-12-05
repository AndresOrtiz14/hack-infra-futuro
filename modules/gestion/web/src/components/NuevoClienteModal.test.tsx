import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { NuevoClienteModal } from './NuevoClienteModal'

/**
 * EL ALTA DESDE VENDER PIDE LO JUSTO PARA FIAR (#9 de la lista del 29-11-2026):
 * nombre y teléfono, con lo que ya se escribió en el buscador. La de Clientes
 * sigue con todo.
 */
function dibujar(props: { paraFiar?: boolean; nombreInicial?: string }): string {
  return renderToStaticMarkup(createElement(NuevoClienteModal, { open: true, onClose: () => {}, onCreated: () => {}, ...props }))
}

describe('el alta de un cliente', () => {
  it('al fiar pide el nombre (con lo ya escrito) y el teléfono, y nada más', () => {
    const html = dibujar({ paraFiar: true, nombreInicial: 'Rosa' })
    expect(html).toContain('Nombre')
    expect(html).toContain('value="Rosa"')
    expect(html).toContain('Teléfono')
    expect(html).not.toContain('RUT')
    expect(html).not.toContain('Le voy a hacer factura')
  })

  it('en Clientes sigue pidiendo RUT, correo, notas y la factura', () => {
    const html = dibujar({})
    expect(html).toContain('RUT (para factura o fiado)')
    expect(html).toContain('Correo')
    expect(html).toContain('Le voy a hacer factura')
  })
})
