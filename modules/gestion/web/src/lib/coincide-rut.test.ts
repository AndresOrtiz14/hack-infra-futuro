import { describe, expect, it } from 'vitest'
import { coincideRut } from './rut'

describe('Buscar por RUT', () => {
  it('encuentra el RUT escrito como se ve en pantalla, con puntos y guion', () => {
    expect(coincideRut('77123456-9', '77.123.456-9')).toBe(true)
    expect(coincideRut('77123456-9', '77.123')).toBe(true)
  })

  it('y escrito sin nada', () => {
    expect(coincideRut('77123456-9', '771234569')).toBe(true)
  })

  it('no encuentra lo que no es, ni busca con un texto sin dígitos', () => {
    expect(coincideRut('77123456-9', '76.543')).toBe(false)
    expect(coincideRut('77123456-9', 'maría')).toBe(false)
    expect(coincideRut(null, '77')).toBe(false)
  })
})
