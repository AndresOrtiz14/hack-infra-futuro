import { describe, expect, it } from 'vitest'
import { confirmacionDeCierre, preguntaAntesDeCerrarLocal, quedaMercaderia, quedaPlata } from './cerrar-un-local'

describe('antes de cerrar un local', () => {
  it('pregunta por su nombre y dice lo que pasa con la gente que vende ahí', () => {
    const texto = preguntaAntesDeCerrarLocal('Sucursal Norte')
    expect(texto).toMatch(/^¿Cerrar Sucursal Norte\?/)
    expect(texto).toMatch(/no va a poder seguir/)
  })

  it('tranquiliza sobre lo que no se pierde, y avisa de la caja abierta', () => {
    const texto = preguntaAntesDeCerrarLocal('Sucursal Norte')
    expect(texto).toMatch(/quedan guardados/)
    expect(texto).toMatch(/reabrir/)
    expect(texto).toMatch(/caja de ese local está abierta/)
  })
})

describe('si al local le queda mercadería', () => {
  it('se reconoce la pregunta del servidor para ofrecer cerrarlo igual', () => {
    expect(quedaMercaderia('SUCURSAL_CON_STOCK')).toBe(true)
    expect(quedaMercaderia('SUCURSAL_CON_CAJA_ABIERTA')).toBe(false)
    expect(quedaMercaderia(null)).toBe(false)
  })
})

describe('cerrar un local con plata en su caja (24-10-2026)', () => {
  it('se pregunta como la mercadería, y se manda lo que se confirmó', () => {
    expect(quedaPlata('SUCURSAL_CON_PLATA_EN_CAJA')).toBe(true)
    expect(confirmacionDeCierre('SUCURSAL_CON_PLATA_EN_CAJA')).toEqual({
      titulo: 'Le queda plata en la caja',
      confirma: { aunConPlata: true },
    })
    expect(confirmacionDeCierre('SUCURSAL_CON_STOCK')?.confirma).toEqual({ aunConStock: true })
    expect(confirmacionDeCierre('OTRA_COSA')).toBeNull()
  })
})
