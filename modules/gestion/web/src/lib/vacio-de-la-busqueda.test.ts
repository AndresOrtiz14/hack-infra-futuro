import { describe, expect, it } from 'vitest'
import { PISTA_CON_RUT, nadaCalzaCon, vacioDeLaBusqueda } from './vacio-de-la-busqueda'

describe('el vacío de una búsqueda', () => {
  it('con búsqueda y clientes cargados dice que no calza, no que no hay', () => {
    expect(vacioDeLaBusqueda('pérez', true, PISTA_CON_RUT)).toEqual({
      titulo: 'Nada calza con "pérez".',
      pista: 'Prueba con menos letras o con el RUT.',
    })
  })

  it('muestra lo escrito sin los espacios de los bordes', () => {
    expect(nadaCalzaCon('  coca cola ')).toBe('Nada calza con "coca cola".')
  })

  it('sin búsqueda el vacío es el de la pantalla', () => {
    expect(vacioDeLaBusqueda('', true, PISTA_CON_RUT)).toBeNull()
    expect(vacioDeLaBusqueda('   ', true, PISTA_CON_RUT)).toBeNull()
  })

  it('si de verdad no hay nada cargado, tampoco es "no calza": se ofrece agregar el primero', () => {
    expect(vacioDeLaBusqueda('pérez', false, PISTA_CON_RUT)).toBeNull()
  })
})

/*
 * LAS PANTALLAS LA USAN. Se lee el código (como `tema.test.ts` lee index.css):
 * Clientes decía "Todavía no tienes clientes" con una búsqueda escrita, y
 * Proveedores tenía su propia frase.
 */
const PANTALLAS = import.meta.glob<string>(['/src/pages/Clientes.tsx', '/src/pages/Proveedores.tsx'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

describe('Clientes y Proveedores', () => {
  it.each(['Clientes', 'Proveedores'])('%s decide el vacío de la búsqueda con vacioDeLaBusqueda', (pantalla) => {
    const codigo = PANTALLAS[`/src/pages/${pantalla}.tsx`]
    expect(codigo).toMatch(/vacioDeLaBusqueda\(\s*q\b/)
    expect(codigo).not.toContain('Ningún proveedor coincide')
  })
})
