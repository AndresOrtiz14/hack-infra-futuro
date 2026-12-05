import { describe, expect, it } from 'vitest'
import { RECORDAR_QUE_NO_EXISTE_MS, codigosQueNoExisten } from './codigos-que-no-existen'

/**
 * EL CÓDIGO QUE NO EXISTE SE RECUERDA UN RATO (#11 de la lista del 29-11-2026):
 * escanear diez veces el mismo producto desconocido no le pregunta diez veces
 * al servidor.
 */
describe('los códigos que el diccionario no conoce', () => {
  it('se recuerdan diez minutos, y después se vuelve a preguntar', () => {
    let ahora = 0
    const memoria = codigosQueNoExisten(() => ahora)
    expect(memoria.noExiste('7801234567890')).toBe(false)

    memoria.anotar('7801234567890')
    ahora = RECORDAR_QUE_NO_EXISTE_MS - 1
    expect(memoria.noExiste('7801234567890')).toBe(true)
    expect(memoria.noExiste(' 7801234567890 ')).toBe(true)

    ahora = RECORDAR_QUE_NO_EXISTE_MS
    expect(memoria.noExiste('7801234567890')).toBe(false)
  })

  it('el que se acaba de cargar como producto se olvida al tiro', () => {
    const memoria = codigosQueNoExisten(() => 0)
    memoria.anotar('7801234567890')
    memoria.olvidar('7801234567890')
    expect(memoria.noExiste('7801234567890')).toBe(false)
  })

  it('no crece sin límite: el más viejo sale primero', () => {
    const memoria = codigosQueNoExisten(() => 0)
    for (let i = 0; i < 501; i += 1) memoria.anotar(String(1_000_000 + i))
    expect(memoria.noExiste('1000000')).toBe(false)
    expect(memoria.noExiste('1000500')).toBe(true)
  })
})
