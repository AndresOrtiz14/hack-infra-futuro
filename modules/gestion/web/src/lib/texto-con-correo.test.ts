import { describe, expect, it } from 'vitest'
import { CORREO_DE_SOPORTE } from './soporte'
import { tramosConCorreo } from './texto-con-correo'

describe('el correo de ayuda adentro de un texto plano', () => {
  it('un texto sin el correo sale entero, en un solo tramo', () => {
    expect(tramosConCorreo('Prueba de nuevo en un momento.')).toEqual([
      { tipo: 'texto', texto: 'Prueba de nuevo en un momento.' },
    ])
  })

  it('separa el correo del resto, sin perder ni una letra ni el punto final', () => {
    const texto = `Si sigue igual, escríbenos a ${CORREO_DE_SOPORTE}.`

    const tramos = tramosConCorreo(texto)

    expect(tramos).toEqual([
      { tipo: 'texto', texto: 'Si sigue igual, escríbenos a ' },
      { tipo: 'correo', texto: CORREO_DE_SOPORTE },
      { tipo: 'texto', texto: '.' },
    ])
    expect(tramos.map((t) => t.texto).join('')).toBe(texto)
  })

  it('encuentra el correo todas las veces que aparece', () => {
    const tramos = tramosConCorreo(`${CORREO_DE_SOPORTE} o ${CORREO_DE_SOPORTE}`)

    expect(tramos.filter((t) => t.tipo === 'correo')).toHaveLength(2)
  })

  it('otro correo NO se vuelve enlace: sería mandar a la persona a escribirle a un tercero', () => {
    expect(tramosConCorreo('Escríbele a rosa@losaromos.cl')).toEqual([
      { tipo: 'texto', texto: 'Escríbele a rosa@losaromos.cl' },
    ])
  })

  it('un texto vacío no tiene tramos', () => {
    expect(tramosConCorreo('')).toEqual([])
  })
})
