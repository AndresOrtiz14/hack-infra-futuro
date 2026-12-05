import { describe, expect, it } from 'vitest'
import { conDetalle } from '../api/error-con-detalle'
import { mensajeDeTraspasosEnCamino } from './traspasos-en-camino-al-apagar'

/**
 * APAGAR TRASPASOS CON MERCADERÍA EN CAMINO (hallazgo 3.1 del ciclo del 01-12):
 * el servidor lo rechaza, y Configuración deja el mensaje junto a la casilla.
 */
describe('mensajeDeTraspasosEnCamino', () => {
  const MENSAJE =
    'Hay un traspaso en camino (N° 12 de Centro a Norte). Recíbelo o anúlalo en Stock, Traspasos, antes de apagar Traspasos.'

  it('del rechazo del servidor saca el mensaje que dice qué hacer', () => {
    const e = conDetalle(new Error(MENSAJE), 409, 'TRASPASOS_EN_CAMINO_AL_APAGAR')

    expect(mensajeDeTraspasosEnCamino(e)).toBe(MENSAJE)
  })

  it('otro error no se muestra junto a Traspasos', () => {
    expect(mensajeDeTraspasosEnCamino(conDetalle(new Error('Para encender...'), 422, 'FISCAL_NO_ESTA_LISTO'))).toBeNull()
    expect(mensajeDeTraspasosEnCamino(new Error('No pudimos conectarnos'))).toBeNull()
    expect(mensajeDeTraspasosEnCamino('raro')).toBeNull()
  })
})
