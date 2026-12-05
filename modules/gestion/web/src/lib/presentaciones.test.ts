import { describe, expect, it } from 'vitest'
import type { Presentacion } from '../api/productos'
import {
  cambiaronLasPresentaciones,
  cuantasPresentaciones,
  filaDesdePresentacion,
  numeroEscrito,
  presentacionDelCodigo,
  presentacionesParaComprar,
  presentacionesParaVender,
  presentacionesParaGuardar,
  renglonDePresentacion,
  FILA_NUEVA,
} from './presentaciones'

const six: Presentacion = {
  id: 'six',
  nombre: 'Six-pack',
  equivalencia: 6,
  precio: 6500,
  precioDeVenta: 6500,
  codigo: '7802100000012',
  codigos: ['7802100000012'],
  paraVender: true,
  paraComprar: false,
}
const caja: Presentacion = {
  ...six,
  id: 'caja',
  nombre: 'Caja',
  equivalencia: 24,
  precio: 24000,
  precioDeVenta: 24000,
  codigo: '17802100000009',
  codigos: ['17802100000009'],
  paraComprar: true,
}
const lata = { id: 'lata', nombre: 'Cristal lata 470', presentaciones: [six, caja] }

describe('las presentaciones en el mostrador', () => {
  it('la pistola lee el código del six-pack: es el six-pack de la lata', () => {
    expect(presentacionDelCodigo([lata], '7802100000012')).toEqual({ producto: lata, presentacion: six })
    // El de la caja, que es otra presentación.
    expect(presentacionDelCodigo([lata], '17802100000009')?.presentacion.id).toBe('caja')
    expect(presentacionDelCodigo([lata], '999')).toBeNull()
    // Un servidor de antes no manda la lista: no se encuentra nada, no se cae.
    expect(presentacionDelCodigo([{ presentaciones: undefined }], '7802100000012')).toBeNull()
  })

  it('un six-pack a $6.500 son 6 latas y $6.500 justos, y lo que ve el cliente dice "Six-pack"', () => {
    const r = renglonDePresentacion('Cristal lata 470', six, 1)
    expect(r.cantidad).toBe(6)
    expect(r.precio * r.cantidad - r.descuento).toBe(6500)
    expect(r.descuento).toBeGreaterThanOrEqual(0)
    expect(r.descripcion).toBe('Cristal lata 470 (Six-pack)')
    const dos = renglonDePresentacion('Cristal lata 470', six, 2)
    expect(dos.cantidad).toBe(12)
    expect(dos.precio * dos.cantidad - dos.descuento).toBe(13000)
    expect(dos.descripcion).toBe('Cristal lata 470 (2 Six-pack)')
  })

  it('el − y el + cuentan de a six-pack', () => {
    expect(cuantasPresentaciones(12, 6)).toBe(2)
    expect(cuantasPresentaciones(7, 6)).toBe(1)
    expect(cuantasPresentaciones(0, 6)).toBe(1)
  })

  it('para vender y para comprar, cada una en su lista', () => {
    expect(presentacionesParaVender(lata).map((p) => p.id)).toEqual(['six', 'caja'])
    expect(presentacionesParaComprar(lata).map((p) => p.id)).toEqual(['caja'])
  })
})

describe('las presentaciones en la ficha', () => {
  it('lo escrito se manda con números de verdad, y la fila vacía se ignora', () => {
    const r = presentacionesParaGuardar([
      { ...FILA_NUEVA, nombre: ' Unidad ', equivalencia: '0,25', precio: '600' },
      { ...FILA_NUEVA },
    ])
    expect(r).toEqual({
      ok: true,
      presentaciones: [{ id: null, nombre: 'Unidad', equivalencia: 0.25, precio: 600, codigo: null, paraVender: true, paraComprar: false }],
    })
  })

  it('lo que falta se dice en palabras', () => {
    expect(presentacionesParaGuardar([{ ...FILA_NUEVA, equivalencia: '6' }])).toMatchObject({ ok: false, problema: expect.stringContaining('nombre') })
    expect(presentacionesParaGuardar([{ ...FILA_NUEVA, nombre: 'Caja', equivalencia: 'x' }])).toMatchObject({
      ok: false,
      problema: expect.stringContaining('cuánto trae "Caja"'),
    })
    expect(
      presentacionesParaGuardar([{ ...FILA_NUEVA, nombre: 'Caja', equivalencia: '24', paraVender: false, paraComprar: false }]),
    ).toMatchObject({ ok: false, problema: expect.stringContaining('para vender, para comprar o para las dos') })
  })

  it('volver a guardar lo mismo no llama al servidor', () => {
    const r = presentacionesParaGuardar([six, caja].map(filaDesdePresentacion))
    expect(r.ok && cambiaronLasPresentaciones([six, caja], r.presentaciones)).toBe(false)
    const otra = presentacionesParaGuardar([{ ...filaDesdePresentacion(six), precio: '6300' }])
    expect(otra.ok && cambiaronLasPresentaciones([six, caja], otra.presentaciones)).toBe(true)
  })

  it('"0,25", "0.25" y "1.000,5" se leen como se escriben en Chile', () => {
    expect(numeroEscrito('0,25')).toBe(0.25)
    expect(numeroEscrito('0.25')).toBe(0.25)
    expect(numeroEscrito('1.000,5')).toBe(1000.5)
    expect(numeroEscrito('')).toBeNaN()
    // Revisión del 24-10: "1.000" son mil, como en el resto del sistema, no uno.
    expect(numeroEscrito('1.000')).toBe(1000)
    expect(numeroEscrito('24')).toBe(24)
    expect(numeroEscrito('1.5')).toBe(1.5)
    expect(numeroEscrito('seis')).toBeNaN()
  })
})
