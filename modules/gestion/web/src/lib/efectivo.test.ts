import { describe, expect, it } from 'vitest'
import { diferenciaDeRedondeo, redondearAEfectivo, vueltoEnEfectivo } from './efectivo'

/**
 * En Chile no circulan monedas de $1 ni $5: la Ley 20.956 redondea el pago en
 * efectivo al múltiplo de diez más cercano, y el empate va a favor del cliente.
 */
describe('redondeo del efectivo', () => {
  it('un total que ya es múltiplo de diez no se toca', () => {
    expect(redondearAEfectivo(1230)).toBe(1230)
  })

  it('de 1 a 4 baja', () => {
    expect(redondearAEfectivo(1231)).toBe(1230)
    expect(redondearAEfectivo(1234)).toBe(1230)
  })

  it('el empate en 5 baja: a favor del cliente', () => {
    expect(redondearAEfectivo(1235)).toBe(1230)
  })

  it('de 6 a 9 sube', () => {
    expect(redondearAEfectivo(1236)).toBe(1240)
    expect(redondearAEfectivo(1239)).toBe(1240)
  })

  it('la diferencia dice cuánto se le saca o se le suma a la caja', () => {
    expect(diferenciaDeRedondeo(1234)).toBe(-4)
    expect(diferenciaDeRedondeo(1236)).toBe(4)
    expect(diferenciaDeRedondeo(1230)).toBe(0)
  })

  it('montos chicos también: $3 se paga como $0', () => {
    // Es raro pero pasa con un caramelo suelto, y sin esto el cajero no tiene
    // con qué cobrarlo.
    expect(redondearAEfectivo(3)).toBe(0)
    expect(redondearAEfectivo(7)).toBe(10)
  })
})

describe('el vuelto en efectivo', () => {
  it('sale del total redondeado, igual antes y después de cobrar', () => {
    // $8.295 se cobra $8.290: con $10.000 el vuelto es $1.710, no $1.705.
    expect(vueltoEnEfectivo(10000, 8295)).toBe(1710)
    expect(vueltoEnEfectivo(10000, 8296)).toBe(1700)
  })

  it('pagando justo lo redondeado no hay vuelto que dar', () => {
    expect(vueltoEnEfectivo(8290, 8295)).toBe(0)
  })

  it('sin pago o si no alcanza, no hay vuelto', () => {
    expect(vueltoEnEfectivo(null, 8295)).toBeNull()
    expect(vueltoEnEfectivo(0, 8295)).toBeNull()
    expect(vueltoEnEfectivo(5000, 8295)).toBeNull()
  })
})
