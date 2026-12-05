import { describe, expect, it } from 'vitest'
import {
  autorizacionParaLaVenta,
  descuentosSinAutorizar,
  marcarAutorizados,
  olvidarAutorizaciones,
  pasaElTope,
  porcentajeDelDescuento,
  resumenDelDescuento,
  type RenglonConDescuento,
} from './rastro-del-cajero'

const queso: RenglonConDescuento = { id: 'q', descripcion: 'Queso mantecoso', precio: 10000, cantidad: 1, descuento: 3000 }
const pan: RenglonConDescuento = { id: 'p', descripcion: 'Pan amasado', precio: 1000, cantidad: 2, descuento: 200 }

describe('el descuento a mano sobre el tope', () => {
  it('se mide en % de lo que vale el renglón', () => {
    expect(porcentajeDelDescuento(queso)).toBe(30)
    expect(porcentajeDelDescuento(pan)).toBe(10)
  })

  it('con tope de 20%, el 30% pide la clave y el 10% no; sin tope, nada', () => {
    expect(pasaElTope(queso, 20)).toBe(true)
    expect(pasaElTope(pan, 20)).toBe(false)
    expect(pasaElTope(queso, null)).toBe(false)
    expect(pasaElTope(queso, undefined)).toBe(false)
  })

  it('lo ya autorizado no se vuelve a pedir, salvo que crezca en %', () => {
    expect(descuentosSinAutorizar([queso, pan], 20)).toEqual([queso])
    expect(descuentosSinAutorizar([{ ...queso, porcentajeAutorizado: 30 }], 20)).toEqual([])
    expect(descuentosSinAutorizar([{ ...queso, descuento: 4000, porcentajeAutorizado: 30 }], 20)).toHaveLength(1)
    // Menos descuento que lo autorizado no pide nada.
    expect(descuentosSinAutorizar([{ ...queso, descuento: 2500, porcentajeAutorizado: 30 }], 20)).toEqual([])
  })

  it('bajar la cantidad con el mismo descuento en pesos lo hace crecer en %, y pide la clave de nuevo', () => {
    // Dos quesos con $6.000 de descuento = 30%, autorizado. Con uno solo, los mismos $6.000 son el 60%.
    const dos = { ...queso, cantidad: 2, descuento: 6000 }
    const [autorizado] = marcarAutorizados([dos], 20, 30, 'aut-1')
    expect(descuentosSinAutorizar([autorizado], 20)).toEqual([])
    expect(descuentosSinAutorizar([{ ...autorizado, cantidad: 1 }], 20)).toHaveLength(1)
  })

  it('con la venta va la autorización del mayor % de la cuenta', () => {
    const viejo = { ...queso, porcentajeAutorizado: 30, autorizacionId: 'aut-1' }
    const nuevo = { ...pan, descuento: 800, porcentajeAutorizado: 40, autorizacionId: 'aut-2' }
    expect(autorizacionParaLaVenta([viejo, nuevo], 20)).toBe('aut-2')
    // Sin tope o sin autorizaciones, no va nada.
    expect(autorizacionParaLaVenta([viejo, nuevo], null)).toBeUndefined()
    expect(autorizacionParaLaVenta([queso, pan], 20)).toBeUndefined()
  })

  it('la autorización nueva cubre el mayor % de toda la cuenta, también lo autorizado antes', () => {
    const viejo = { ...queso, porcentajeAutorizado: 30, autorizacionId: 'aut-1' }
    const otro = { ...pan, descuento: 500 }
    // Se pide por el pan (25%), pero se autoriza el 30% del queso: una sola autorización alcanza para la venta.
    expect(resumenDelDescuento([otro], [viejo, otro]).porcentaje).toBe(30)
    const marcados = marcarAutorizados([viejo, otro], 20, 30, 'aut-2')
    expect(marcados.map((r) => r.autorizacionId)).toEqual(['aut-2', 'aut-2'])
    expect(autorizacionParaLaVenta(marcados, 20)).toBe('aut-2')
  })

  it('si el servidor dice que la autorización no alcanza, se olvida y se vuelve a pedir', () => {
    const olvidados = olvidarAutorizaciones([{ ...queso, porcentajeAutorizado: 30, autorizacionId: 'aut-1' }, pan])
    expect(olvidados).toEqual([queso, pan])
    expect(descuentosSinAutorizar(olvidados, 20)).toEqual([queso])
  })

  it('a la bitácora va el mayor %, la suma y sobre qué', () => {
    expect(resumenDelDescuento([queso, { ...pan, descuento: 1000 }])).toEqual({
      porcentaje: 50,
      monto: 4000,
      sobre: 'Queso mantecoso, Pan amasado',
    })
  })
})
