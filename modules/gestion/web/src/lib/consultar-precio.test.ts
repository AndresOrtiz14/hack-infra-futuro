import { describe, expect, it } from 'vitest'
import { buscadorDe, camposDeProducto } from './buscar'
import { consultarPrecio } from './consultar-precio'

const productos = [
  { id: 'coca', nombre: 'Coca Cola 1,5 L', codigo: '7801610001196', codigosAlternativos: ['7801610001899'] },
  { id: 'pan', nombre: 'Pan amasado', codigo: null, codigosAlternativos: [] },
  { id: 'azucar', nombre: 'Azúcar Iansa 1 kg', codigo: '7802820500018', codigosAlternativos: null },
  { id: 'coca-usa', nombre: 'Coca-Cola importada', codigo: '049000028911', codigosAlternativos: null },
]
const buscador = buscadorDe(productos, camposDeProducto)
const consultar = (escrito: string) => consultarPrecio(escrito, productos, buscador)

describe('Ver un precio sin armar una venta', () => {
  it('encuentra por el código que trae la pistola', () => {
    expect(consultar('7801610001196')).toEqual({ tipo: 'encontrado', producto: productos[0] })
  })

  it('encuentra por el código del envase nuevo, igual que en Vender', () => {
    expect(consultar('7801610001899')).toEqual({ tipo: 'encontrado', producto: productos[0] })
  })

  it('el UPC-A cargado con 12 dígitos se encuentra leído como EAN-13 con cero adelante', () => {
    expect(consultar('0049000028911')).toEqual({ tipo: 'encontrado', producto: productos[3] })
  })

  it('encuentra por nombre escrito sin tildes', () => {
    expect(consultar('azucar')).toEqual({ tipo: 'encontrado', producto: productos[2] })
  })

  it('dice que no está cuando el código no es de ningún producto', () => {
    expect(consultar('7790895000997')).toEqual({ tipo: 'no_esta' })
  })

  it('sin nada escrito no muestra nada', () => {
    expect(consultar('   ')).toBeNull()
  })
})
