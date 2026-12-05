import { describe, expect, it } from 'vitest'
import { cobroDelRetiro } from './saldo-del-retiro'

/**
 * CON PROMOCIÓN, SE COBRA EL SALDO DE LA BOLETA (revisión del 28-11). Encargo
 * de $30.000 con $10.000 de abono y una promo que deja la boleta en $27.000: la
 * pantalla decía "Cobrar $20.000" y la caja esperaba $17.000.
 */
describe('Cuánto se cobra al entregar el encargo', () => {
  const encargo = { total: 30000, senia: 10000, saldo: 20000 }

  it('con la boleta del servidor, cobra su saldo y avisa que la boleta es otra', () => {
    const cobro = cobroDelRetiro(encargo, { total: 27000, abono: 10000, saldo: 17000, sobrante: 0 })
    expect(cobro.saldo).toBe(17000)
    expect(cobro.total).toBe(27000)
    expect(cobro.boletaDistinta).toBe(true)
  })

  it('sin promo, la boleta es la del encargo', () => {
    const cobro = cobroDelRetiro(encargo, { total: 30000, abono: 10000, saldo: 20000, sobrante: 0 })
    expect(cobro.saldo).toBe(20000)
    expect(cobro.boletaDistinta).toBe(false)
  })

  it('si el abono pasa la boleta, no se cobra nada y se dice cuánto devolver', () => {
    const cobro = cobroDelRetiro({ total: 30000, senia: 30000, saldo: 0 }, { total: 27000, abono: 30000, saldo: 0, sobrante: 3000 })
    expect(cobro.saldo).toBe(0)
    expect(cobro.sobrante).toBe(3000)
  })

  it('sin respuesta del servidor (uno de antes), lo de lista, como siempre', () => {
    expect(cobroDelRetiro(encargo, null)).toEqual({ total: 30000, abono: 10000, saldo: 20000, sobrante: 0, boletaDistinta: false })
  })
})
