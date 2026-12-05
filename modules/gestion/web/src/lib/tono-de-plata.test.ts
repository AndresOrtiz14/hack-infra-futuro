import { describe, expect, it } from 'vitest'
import { tonoDeMovimiento } from './tono-de-plata'

describe('El color de lo que entra y sale de la caja', () => {
  it('sin movimiento no hay color: un $0 en rojo parece un problema', () => {
    expect(tonoDeMovimiento(0, 'sale')).toBe('')
    expect(tonoDeMovimiento(0, 'entra')).toBe('')
  })

  it('lo que entró va en verde y lo que salió en rojo', () => {
    expect(tonoDeMovimiento(45140, 'entra')).toBe('text-ok')
    expect(tonoDeMovimiento(2500, 'sale')).toBe('text-error')
  })
})
