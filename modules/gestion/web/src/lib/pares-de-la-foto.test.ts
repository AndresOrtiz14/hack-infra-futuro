import { describe, expect, it } from 'vitest'
import type { RenglonLeido } from '../api/proveedores'
import {
  costoConIva,
  cuantosListos,
  estadoDelPar,
  nombreParaCrear,
  palabrasParaComparar,
  parecidos,
  siguientePorMirar,
} from './pares-de-la-foto'

const renglon = (por?: string, productoId = 'p1'): RenglonLeido =>
  ({
    numero: 1,
    nombre: 'BEBIDA 3LT',
    propuesta: por === undefined ? null : { productoId, por, enBultos: false },
  }) as unknown as RenglonLeido

const productos = [
  { id: 'cola', nombre: 'Bebida cola 3 lt' },
  { id: 'naranja', nombre: 'Bebida naranja 3 lt' },
  { id: 'agua', nombre: 'Agua mineral 500 cc' },
  { id: 'pisco', nombre: 'Pisco 35° 1 lt' },
]

describe('el estado de cada par', () => {
  it('lo reconocido por código está claro; lo parecido hay que mirarlo', () => {
    expect(estadoDelPar(renglon('codigo'), { productoId: 'p1' }, false)).toBe('seguro')
    expect(estadoDelPar(renglon('parecido'), { productoId: 'p1' }, false)).toBe('mirar')
    expect(estadoDelPar(renglon('parecido'), { productoId: 'p1' }, true)).toBe('seguro')
  })

  it('si la persona eligió otro, ya está mirado; sin producto falta; fuera si no es mercadería', () => {
    expect(estadoDelPar(renglon('parecido'), { productoId: 'otro' }, false)).toBe('seguro')
    expect(estadoDelPar(renglon(), {}, false)).toBe('falta')
    expect(estadoDelPar(renglon(), { omitir: true }, false)).toBe('fuera')
  })

  it('cuenta los listos y busca el siguiente por mirar dando la vuelta', () => {
    const estados = ['seguro', 'mirar', 'fuera', 'falta'] as const
    expect(cuantosListos(estados)).toBe(2)
    expect(siguientePorMirar(estados, 1)).toBe(3)
    expect(siguientePorMirar(estados, 3)).toBe(1)
    expect(siguientePorMirar(['seguro', 'fuera'], 0)).toBeNull()
  })
})

describe('sugerir productos parecidos', () => {
  it('despega los números de su unidad y saca las tildes', () => {
    expect(palabrasParaComparar('BEBIDA 3LT')).toEqual(['bebida', '3', 'lt'])
    expect(palabrasParaComparar('AGUA MIN 500CC')).toEqual(['agua', 'min', '500', 'cc'])
    expect(palabrasParaComparar('Pisco 35° 1 lt')).toEqual(['pisco', '35', '1', 'lt'])
  })

  it('sugiere las dos bebidas de 3 litros, y el agua por la palabra cortada', () => {
    expect(parecidos('BEBIDA 3LT', productos).map((p) => p.id)).toEqual(['cola', 'naranja'])
    expect(parecidos('AGUA MIN 500CC', productos).map((p) => p.id)).toEqual(['agua'])
  })

  it('no sugiere cualquier cosa', () => {
    expect(parecidos('CERVEZA LATA 470CC', productos)).toEqual([])
    expect(parecidos('', productos)).toEqual([])
  })
})

describe('crear el producto desde el papel', () => {
  it('nace con el nombre del papel sin mayúsculas sostenidas', () => {
    expect(nombreParaCrear('  AGUA MIN   500CC ')).toBe('Agua min 500cc')
  })

  it('muestra el costo con IVA, salvo que sea exento', () => {
    expect(costoConIva(320, false)).toBe(381)
    expect(costoConIva(320, true)).toBe(320)
  })
})
