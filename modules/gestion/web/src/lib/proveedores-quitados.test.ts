import { describe, expect, it } from 'vitest'
import {
  choqueDeRut,
  nombreDelProveedor,
  opcionesParaMirarFacturas,
  separarQuitados,
} from './proveedores-quitados'

const espiga = { id: 'p1', nombre: 'Panadería La Espiga', rut: '76123456-0', activo: true }
const cecinas = { id: 'p2', nombre: 'Cecinas del Sur', rut: '77777777-7', activo: false }
const feria = { id: 'p3', nombre: 'Feria Local', rut: null, activo: true }
const todos = [cecinas, espiga, feria]

describe('Los proveedores quitados', () => {
  it('la lista de todos los días no trae a los quitados, y el selector de la factura tampoco', () => {
    const { enLista, quitados } = separarQuitados(todos)

    expect(enLista.map((p) => p.nombre)).toEqual(['Feria Local', 'Panadería La Espiga'])
    expect(quitados.map((p) => p.nombre)).toEqual(['Cecinas del Sur'])
  })

  it('la factura pendiente de un proveedor quitado sigue diciendo de quién es', () => {
    // Antes decía solo "Proveedor": la lista traía únicamente a los activos.
    expect(nombreDelProveedor(todos, 'p2')).toBe('Cecinas del Sur')
    expect(nombreDelProveedor(todos, 'no-esta')).toBe('Proveedor')
  })

  it('en Compras se puede mirar el historial del quitado, al final y dicho como tal', () => {
    expect(opcionesParaMirarFacturas(todos)).toEqual([
      { id: 'p3', texto: 'Todas las de Feria Local' },
      { id: 'p1', texto: 'Todas las de Panadería La Espiga' },
      { id: 'p2', texto: 'Todas las de Cecinas del Sur (desactivado)' },
    ])
  })
})

describe('El RUT que ya es de otro proveedor', () => {
  it('con el RUT de un quitado ofrece volver a ponerlo, aunque se escriba con puntos', () => {
    const choque = choqueDeRut(todos, '77.777.777-7')

    expect(choque?.proveedor.id).toBe('p2')
    expect(choque?.quitado).toBe(true)
    expect(choque?.mensaje).toBe(
      'El RUT 77.777.777-7 es de "Cecinas del Sur", que desactivaste. Puedes reactivarlo, con sus compras.',
    )
  })

  it('con el RUT de uno que está en la lista dice de quién es', () => {
    const choque = choqueDeRut(todos, '76123456-0')

    expect(choque?.quitado).toBe(false)
    expect(choque?.mensaje).toBe('El RUT 76.123.456-0 ya lo tiene "Panadería La Espiga". Búscalo en la lista.')
  })

  it('al crear con el RUT de un quitado, el botón de volver a ponerlo se ofrece', () => {
    expect(choqueDeRut(todos, '77.777.777-7')?.ofrecerVolverAPoner).toBe(true)
  })

  it('al CORREGIR otro con el RUT de un quitado no se ofrece volver a ponerlo, y se le da la salida', () => {
    // El proveedor parche sin RUT que se creó cuando el RUT no se podía
    // reusar. Si al corregirlo apretaba "Volver a poner", se reactivaba el
    // viejo, el formulario se cerraba con lo escrito y quedaban dos
    // proveedores para el mismo negocio, con la deuda repartida.
    const choque = choqueDeRut(todos, '77.777.777-7', 'p3')

    expect(choque?.quitado).toBe(true)
    expect(choque?.ofrecerVolverAPoner).toBe(false)
    expect(choque?.mensaje).toBe(
      'El RUT 77.777.777-7 es de "Cecinas del Sur", que desactivaste, y no puede quedar en dos proveedores. Para guardar este, deja el RUT vacío.',
    )
  })

  it('con el RUT de uno que está en la lista nunca se ofrece volver a ponerlo', () => {
    expect(choqueDeRut(todos, '76123456-0')?.ofrecerVolverAPoner).toBe(false)
  })

  it('corregir a un proveedor dejándole su propio RUT no choca', () => {
    expect(choqueDeRut(todos, '76.123.456-0', 'p1')).toBeNull()
  })

  it('un RUT libre, o nada escrito todavía, no choca', () => {
    expect(choqueDeRut(todos, '12.345.678-5')).toBeNull()
    expect(choqueDeRut(todos, '')).toBeNull()
    expect(choqueDeRut(todos, '7')).toBeNull()
  })
})
