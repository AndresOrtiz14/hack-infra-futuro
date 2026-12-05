import { describe, expect, it } from 'vitest'
import {
  CODIGOS_ILA,
  DECIMAS_DE_TASA_ILA,
  OPCIONES_ILA,
  ilaDeLaCompra,
  montoIla,
  rotuloIla,
  vendeBebidas,
} from './impuesto-a-las-bebidas'

describe('el impuesto a las bebidas', () => {
  /**
   * LA MISMA TABLA QUE EL BACKEND. El servidor tiene la suya en
   * `src/shared/domain/impuesto-a-las-bebidas.ts`, con este mismo test: si una
   * tasa cambia en un lado y no en el otro, la pantalla muestra un costo y el
   * servidor guarda otro.
   */
  it('tiene las cinco tasas del Formato DTE del SII, iguales a las del servidor', () => {
    expect(CODIGOS_ILA).toEqual(['24', '25', '26', '27', '271'])
    expect(DECIMAS_DE_TASA_ILA).toEqual({ '24': 315, '25': 205, '26': 205, '27': 100, '271': 180 })
  })

  it('un pisco de $10.000 neto paga $3.150', () => {
    expect(montoIla('24', 10_000)).toBe(3150)
  })

  it('el selector dice las opciones en palabras, con "No paga" primero', () => {
    expect(OPCIONES_ILA.map((o) => o.texto)).toEqual([
      'No paga',
      'Licores y destilados · 31,5 %',
      'Vinos · 20,5 %',
      'Cervezas y otras alcohólicas · 20,5 %',
      'Bebidas · 10 %',
      'Bebidas con mucha azúcar · 18 %',
    ])
    expect(rotuloIla('24')).toBe('Licores y destilados · 31,5 %')
  })

  describe('a quién se le pregunta', () => {
    it('a la botillería, al almacén y al mayorista', () => {
      expect(vendeBebidas({ rubro: 'botilleria' })).toBe(true)
      expect(vendeBebidas({ rubro: 'almacen' })).toBe(true)
      expect(vendeBebidas({ rubro: 'distribuidora' })).toBe(true)
    })

    it('no a la panadería ni a un rubro que no conoce', () => {
      expect(vendeBebidas({ rubro: 'panaderia' })).toBe(false)
      expect(vendeBebidas({ rubro: 'ferreteria' })).toBe(false)
      expect(vendeBebidas(null)).toBe(false)
    })
  })

  describe('el de una compra a mano', () => {
    it('suma por código y redondea una vez, como el proveedor', () => {
      // Renglón por renglón serían 68 × 3 = 204; sobre la suma, 205.
      const ila = ilaDeLaCompra([
        { codigoIla: '25', neto: 333 },
        { codigoIla: '25', neto: 333 },
        { codigoIla: '25', neto: 333 },
        { codigoIla: null, neto: 5_000 },
      ])
      expect(ila).toEqual([{ codigo: '25', base: 999, calculado: 205, monto: 205, corregido: false }])
    })

    it('separa los códigos en el orden de la tabla', () => {
      const ila = ilaDeLaCompra([
        { codigoIla: '27', neto: 1_000 },
        { codigoIla: '24', neto: 10_000 },
      ])
      expect(ila.map((i) => [i.codigo, i.monto])).toEqual([
        ['24', 3150],
        ['27', 100],
      ])
    })

    it('gana el total corregido a mano', () => {
      const [pisco] = ilaDeLaCompra([{ codigoIla: '24', neto: 10_000 }], { '24': 3151 })
      expect(pisco).toMatchObject({ calculado: 3150, monto: 3151, corregido: true })
    })

    it('sin renglones con impuesto no hay nada que mostrar', () => {
      expect(ilaDeLaCompra([{ codigoIla: null, neto: 10_000 }])).toEqual([])
    })
  })
})
