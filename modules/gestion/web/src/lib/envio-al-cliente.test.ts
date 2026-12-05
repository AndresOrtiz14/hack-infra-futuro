import { describe, expect, it } from 'vitest'
import type { EnvioAlCliente } from '../api/dte'
import { pareceCorreo, queMostrarDelEnvio } from './envio-al-cliente'

const base: EnvioAlCliente = {
  corresponde: true,
  estado: null,
  correo: null,
  enviadoEn: null,
  motivo: null,
  intentos: 0,
  correoSugerido: 'dte@delsur.cl',
}

describe('la factura que se le manda al cliente', () => {
  it('la boleta, lo del consumidor final y un servidor anterior no muestran nada', () => {
    expect(queMostrarDelEnvio(null, true)).toBeNull()
    expect(queMostrarDelEnvio({ ...base, corresponde: false }, true)).toBeNull()
  })

  it('salió: dice a dónde y deja volver a mandarla', () => {
    const que = queMostrarDelEnvio({ ...base, estado: 'enviado', correo: 'dte@delsur.cl', enviadoEn: '2026-10-19T15:05:00.000Z' }, true)
    expect(que).toMatchObject({ tono: 'bien', puedeMandar: true, pideCorreo: false, boton: 'Volver a mandar' })
    expect(que?.texto).toContain('dte@delsur.cl')
    expect(que?.texto).toContain('con el XML y el PDF')
  })

  it('sin correo: lo pide en la misma venta', () => {
    expect(queMostrarDelEnvio({ ...base, estado: 'sin_correo', correoSugerido: null }, true)).toMatchObject({
      texto: 'Falta el correo de intercambio del cliente. Escríbelo y se lo mandamos; queda guardado en su ficha.',
      pideCorreo: true,
      boton: 'Guardar y mandar',
    })
  })

  it('el correo falló: dice por qué y deja reintentar', () => {
    const que = queMostrarDelEnvio({ ...base, estado: 'fallo', motivo: 'No se pudo mandar el correo.' }, true)
    expect(que).toMatchObject({ tono: 'aviso', puedeMandar: true, boton: 'Volver a intentar' })
    expect(que?.texto).toBe('No se le pudo mandar al cliente. No se pudo mandar el correo.')
  })

  it('mientras el SII no la acepte, solo avisa que saldrá sola', () => {
    expect(queMostrarDelEnvio(base, false)).toMatchObject({
      texto: 'Se le manda al cliente apenas el SII la acepte, a dte@delsur.cl.',
      tono: 'espera',
      puedeMandar: false,
    })
  })

  it('aceptada antes de que existiera el envío: ofrece mandarla ahora', () => {
    expect(queMostrarDelEnvio(base, true)).toMatchObject({ boton: 'Mandar ahora', puedeMandar: true })
    expect(queMostrarDelEnvio({ ...base, correoSugerido: null }, true)).toMatchObject({ pideCorreo: true })
  })

  it('reconoce un correo a medio escribir', () => {
    expect(pareceCorreo(' dte@delsur.cl ')).toBe(true)
    expect(pareceCorreo('dte@delsur')).toBe(false)
    expect(pareceCorreo('dte arroba delsur.cl')).toBe(false)
  })
})
