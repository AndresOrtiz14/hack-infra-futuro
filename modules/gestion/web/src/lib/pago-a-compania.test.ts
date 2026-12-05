import { describe, expect, it } from 'vitest'
import { RespuestaConError } from '../api/errores'
import { MOTIVOS_DEL_PAGO_DE_MAS, elPagoPideClave, textoDelPagoDeMas } from './pago-a-compania'

/* P9: pagarle a la compañía más de lo que se le debe pide la clave de un administrador. */
describe('"Le pagué a la compañía" por más de lo que se debe', () => {
  it('el 409 del servidor que pide la clave abre el cuadro de la clave; cualquier otro error no', () => {
    const pideClave = new RespuestaConError('A Recarga Entel se le deben $9.500.', 409, { code: 'PAGO_A_COMPANIA_PIDE_CLAVE' })
    expect(elPagoPideClave(pideClave)).toBe(true)
    expect(elPagoPideClave(new RespuestaConError('Esa no es una clave', 409, { code: 'CLAVE_INCORRECTA' }))).toBe(false)
    expect(elPagoPideClave(new Error('sin red'))).toBe(false)
  })

  it('el cuadro dice cuánto se debe y que queda en la bitácora, sin voseo ni "plata"', () => {
    const texto = textoDelPagoDeMas('A Recarga Entel se le deben $9.500. Para anotar un pago mayor hace falta la clave de un administrador.')
    expect(texto).toContain('$9.500')
    expect(texto).toContain('bitácora')
    for (const t of [texto, ...MOTIVOS_DEL_PAGO_DE_MAS]) expect(t).not.toMatch(/plata|pagaste vos|tenés/)
  })
})
