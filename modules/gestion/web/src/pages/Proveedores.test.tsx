import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Proveedor } from '../api/proveedores'
import { FormularioProveedor } from './Proveedores'

/**
 * EL FORMULARIO DE PROVEEDOR CUANDO EL RUT ES DE UNO QUITADO.
 *
 * Se dibuja con `renderToStaticMarkup`, sin navegador, así que no se puede
 * escribir en el campo: el RUT que choca llega ya puesto en la ficha que se
 * corrige. Lo que se prueba es la única decisión de la pantalla que cuesta
 * plata: qué botón aparece al lado del aviso.
 */

const quitado: Proveedor = {
  id: 'p-viejo',
  nombre: 'Verduras del Valle',
  rut: '77777777-7',
  activo: false,
  telefono: null,
  email: null,
  notas: null,
}

const parche: Proveedor = {
  id: 'p-parche',
  nombre: 'Verduras Valle',
  // Lo que don Claudio acaba de escribir al corregir el proveedor parche.
  rut: '77777777-7',
  activo: true,
  telefono: null,
  email: null,
  notas: null,
}

const formulario = (props: { proveedor?: Proveedor; todos: Proveedor[] }) =>
  renderToStaticMarkup(
    createElement(FormularioProveedor, { ...props, onClose: () => {}, onGuardado: () => {} }),
  )

describe('Corregir un proveedor con el RUT de uno quitado', () => {
  it('no ofrece volver a poner al quitado: le cerraba el formulario y le partía la deuda en dos', () => {
    const html = formulario({ proveedor: parche, todos: [quitado, parche] })

    expect(html).not.toContain('Reactivar a')
    expect(html).toContain('Para guardar este, deja el RUT vacío.')
  })
})
