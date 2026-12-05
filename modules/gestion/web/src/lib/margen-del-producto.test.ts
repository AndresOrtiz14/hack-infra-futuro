import { describe, expect, it } from 'vitest'
import { colorDelMargen, costoYMargen, margen, margenConLoQueDeja, tonoDelMargen } from './margen-del-producto'

describe('El margen de un producto', () => {
  it('se calcula sobre el precio sin IVA, que no es ganancia', () => {
    // $2.890 con IVA son $2.429 netos; con costo $2.100 deja 16%.
    expect(margen({ precio: 2890, costo: 2100, tasaIva: '19' })).toBe('16%')
  })

  it('el exento no descuenta IVA', () => {
    expect(margen({ precio: 1000, costo: 800, tasaIva: '0' })).toBe('25%')
  })

  it('sin costo no inventa un margen', () => {
    expect(margen({ precio: 1000, costo: null, tasaIva: '19' })).toBe('')
  })
})

describe('El costo y el margen debajo del nombre, en el celular', () => {
  it('van en una sola línea', () => {
    expect(costoYMargen({ precio: 2890, costo: 2100, tasaIva: '19' })).toBe('costo $2.100 · margen 16%')
  })

  it('sin costo cargado no dice nada', () => {
    expect(costoYMargen({ precio: 2890, costo: 0, tasaIva: '19' })).toBe('')
  })
})

describe('El color del margen en la lista', () => {
  it('un margen sano va en letra normal, no en verde', () => {
    // $2.890 con costo $1.700: 43%.
    expect(colorDelMargen({ precio: 2890, costo: 1700, tasaIva: '19' })).toBe('text-tinta')
    expect(tonoDelMargen(15)).toBe('normal')
    expect(tonoDelMargen(300)).toBe('normal')
  })

  it('bajo 15% va en ámbar: el aceite con 11% no se lee como bueno', () => {
    // $2.890 con costo $2.190: 11%.
    expect(colorDelMargen({ precio: 2890, costo: 2190, tasaIva: '19' })).toBe('text-alerta')
    expect(tonoDelMargen(14)).toBe('bajo')
    expect(tonoDelMargen(1)).toBe('bajo')
  })

  it('cero o negativo va en rojo: se vende a pérdida', () => {
    expect(tonoDelMargen(0)).toBe('raro')
    expect(colorDelMargen({ precio: 1000, costo: 1200, tasaIva: '19' })).toBe('text-error')
  })

  it('más de 300% va en rojo: casi siempre es un cero de más', () => {
    expect(tonoDelMargen(301)).toBe('raro')
    // El pan a $22.900 con costo $1.500: 1183%.
    expect(colorDelMargen({ precio: 22_900, costo: 1500, tasaIva: '19' })).toBe('text-error')
  })

  it('sin costo no hay margen que pintar', () => {
    expect(tonoDelMargen(null)).toBe('normal')
  })
})

describe('"Margen" dice lo mismo en Productos y en Reportes (#163)', () => {
  it('en Reportes es el % sobre el costo, como en Productos, con los pesos al lado', () => {
    expect(margenConLoQueDeja(16, 618)).toBe('16% · deja $618')
  })

  it('sin costo no dice nada; con el costo en cero, solo los pesos', () => {
    expect(margenConLoQueDeja(null, null)).toBe('')
    expect(margenConLoQueDeja(null, 1850)).toBe('deja $1.850')
  })
})
