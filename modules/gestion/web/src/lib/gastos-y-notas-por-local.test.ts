import { describe, expect, it } from 'vitest'
import {
  GENERAL_DEL_NEGOCIO,
  borradoresDelLocal,
  localDelGastoEnLaVentana,
  localPropuestoParaLaNota,
  nombreDelLocal,
  partirGastos,
  totalesPorLocal,
} from './gastos-y-notas-por-local'

const CENTRO = { id: 'local-centro', nombre: 'Centro' }
const NORTE = { id: 'local-norte', nombre: 'Norte' }
const LOCALES = [CENTRO, NORTE]

describe('el nombre del local en la columna', () => {
  it('dice el nombre del local, y General del negocio para el que no es de ninguno', () => {
    expect(nombreDelLocal(NORTE.id, LOCALES)).toBe('Norte')
    expect(nombreDelLocal(null, LOCALES)).toBe(GENERAL_DEL_NEGOCIO)
  })

  it('sin el dato (servidor anterior) no inventa nada', () => {
    expect(nombreDelLocal(undefined, LOCALES)).toBe('')
  })

  it('un local que ya no está en la lista no queda como un código', () => {
    expect(nombreDelLocal('local-cerrado', LOCALES)).toBe('Otro local')
  })
})

describe('los gastos de un local y los generales del negocio', () => {
  const gastos = [
    { monto: 1000, sucursalId: CENTRO.id },
    { monto: 4000, sucursalId: null },
    { monto: 500 }, // servidor anterior: del local donde se mira
  ]

  it('parado en un local, los generales van aparte', () => {
    const { propios, generales } = partirGastos(gastos, false)
    expect(propios.map((g) => g.monto)).toEqual([1000, 500])
    expect(generales.map((g) => g.monto)).toEqual([4000])
  })

  it('en todos los locales van todos juntos', () => {
    const { propios, generales } = partirGastos(gastos, true)
    expect(propios).toHaveLength(3)
    expect(generales).toHaveLength(0)
  })
})

describe('cuánto se gastó en cada local', () => {
  it('una fila por local y General al final, y las filas suman el total del negocio', () => {
    const gastos = [
      { monto: 1000, sucursalId: CENTRO.id },
      { monto: 2000, sucursalId: NORTE.id },
      { monto: 8000, sucursalId: NORTE.id },
      { monto: 4000, sucursalId: null },
    ]
    const filas = totalesPorLocal(gastos, LOCALES)
    expect(filas).toEqual([
      { id: CENTRO.id, nombre: 'Centro', total: 1000 },
      { id: NORTE.id, nombre: 'Norte', total: 10000 },
      { id: null, nombre: GENERAL_DEL_NEGOCIO, total: 4000 },
    ])
    expect(filas.reduce((s, f) => s + f.total, 0)).toBe(gastos.reduce((s, g) => s + g.monto, 0))
  })

  it('un local sin gastos no aparece, y el de un local cerrado no se pierde', () => {
    const filas = totalesPorLocal([{ monto: 700, sucursalId: 'local-cerrado' }], LOCALES)
    expect(filas).toEqual([{ id: 'local-cerrado', nombre: 'Otro local', total: 700 }])
  })
})

describe('de qué local queda el gasto, dicho en la ventana', () => {
  it('parado en un local, el de acá', () => {
    expect(localDelGastoEnLaVentana({ consolidado: false, localDeLaCuenta: NORTE.id })).toEqual({ tipo: 'el-de-aca' })
  })

  it('en todos los locales con la caja de un local, el de esa caja', () => {
    expect(localDelGastoEnLaVentana({ consolidado: true, localDeLaCuenta: NORTE.id })).toEqual({
      tipo: 'el-de-la-caja',
      sucursalId: NORTE.id,
    })
  })

  it('en todos los locales con el banco, se elige el local o General', () => {
    expect(localDelGastoEnLaVentana({ consolidado: true, localDeLaCuenta: null })).toEqual({ tipo: 'se-elige' })
  })
})

describe('el local de la nota de crédito desde todos los locales', () => {
  it('propone el local donde se hizo la venta', () => {
    expect(localPropuestoParaLaNota(NORTE.id, LOCALES)).toBe(NORTE.id)
  })

  it('si el local de la venta ya cerró, no propone uno al azar', () => {
    expect(localPropuestoParaLaNota('local-cerrado', LOCALES)).toBe('')
    expect(localPropuestoParaLaNota(undefined, LOCALES)).toBe('')
  })

  it('con un solo local abierto, ese', () => {
    expect(localPropuestoParaLaNota(undefined, [CENTRO])).toBe(CENTRO.id)
  })

  it('al reintentar, solo reusa los borradores del local elegido', () => {
    const borradores = [
      { id: 'a', sucursalId: CENTRO.id },
      { id: 'b', sucursalId: NORTE.id },
      { id: 'c' }, // servidor anterior
    ]
    expect(borradoresDelLocal(borradores, NORTE.id).map((b) => b.id)).toEqual(['b', 'c'])
    expect(borradoresDelLocal(borradores, null)).toHaveLength(3)
  })
})
