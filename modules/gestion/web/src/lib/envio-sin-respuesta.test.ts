import { describe, expect, it } from 'vitest'
import { RespuestaConError } from '../api/errores'
import {
  avisoAlResolver,
  errorAlResolver,
  sePuedeRevisarConElSii,
  cambioLaLista,
  cuantasLleva,
  errorAlReconsultar,
  LISTO_SE_VUELVE_A_CONSULTAR,
  loQueContestoElSii,
  YA_TIENE_RESPUESTA,
} from './envio-sin-respuesta'

describe('Volver a consultar un envío que el SII no respondió (F4.4)', () => {
  it('el 409 del servidor dice que el envío ya tiene respuesta, no el texto técnico', () => {
    const e = new RespuestaConError('Transición inválida del sobre: aceptado -> enviado', 409, {
      code: 'TRANSICION_SOBRE_INVALIDA',
    })
    expect(errorAlReconsultar(e)).toBe(YA_TIENE_RESPUESTA)
    expect(errorAlReconsultar(e)).toContain('ya tiene respuesta')
    expect(cambioLaLista(e)).toBe(true)
  })

  it('el 404 dice que el envío ya no está, y la lista se pone al día', () => {
    const e = new RespuestaConError('No existe el sobre x', 404, null)
    expect(errorAlReconsultar(e)).toBe('Ese envío ya no está en la lista.')
    expect(cambioLaLista(e)).toBe(true)
  })

  it('otro error deja su mensaje y no cambia la lista', () => {
    const e = new Error('Sin conexión')
    expect(errorAlReconsultar(e)).toBe('Sin conexión')
    expect(cambioLaLista(e)).toBe(false)
    expect(errorAlReconsultar(null)).toMatch(/No se pudo volver a consultar/)
  })

  it('el aviso de listo es el que se pidió', () => {
    expect(LISTO_SE_VUELVE_A_CONSULTAR).toBe('Listo: se vuelve a consultar al SII en los próximos minutos.')
  })

  it('cuenta boletas o documentos según el envío', () => {
    expect(cuantasLleva({ tipoSobre: 'boleta', cantidadDocumentos: 1 })).toBe('1 boleta')
    expect(cuantasLleva({ tipoSobre: 'boleta', cantidadDocumentos: 3 })).toBe('3 boletas')
    expect(cuantasLleva({ tipoSobre: 'dte', cantidadDocumentos: 2 })).toBe('2 documentos')
  })

  it('si el SII contestó (glosa), dice lo que contestó (R1.5)', () => {
    const envio = { glosa: 'Envio con reparos' }
    expect(loQueContestoElSii(envio)).toBe('El SII contestó "Envio con reparos": revísalo en el sitio del SII.')
  })

  it('sin glosa (null, vacía o un servidor anterior), el SII no contestó y todo queda como estaba (R1.5)', () => {
    for (const envio of [{ glosa: null }, { glosa: '  ' }, {}]) {
      expect(loQueContestoElSii(envio)).toBeNull()
    }
  })
})

/**
 * "REVISAR CON EL SII" DE UN ENVÍO EN REVISIÓN (F5.5 del ciclo fiscal,
 * 03-12-2026). Con un 106 o un VOF el envío no se procesó y sus boletas
 * quedaban "enviadas" para siempre.
 */
describe('Revisar con el SII un envío en revisión (F5.5)', () => {
  it('se ofrece solo si el SII contestó algo, y no después de un 409', () => {
    expect(sePuedeRevisarConElSii({ glosa: 'VOF' })).toBe(true)
    expect(sePuedeRevisarConElSii({ glosa: null })).toBe(false)
    expect(sePuedeRevisarConElSii({ glosa: '  ' })).toBe(false)
    expect(sePuedeRevisarConElSii({})).toBe(false)
    expect(sePuedeRevisarConElSii({ glosa: 'VOF' }, true)).toBe(false)
  })

  it('"No llegó" dice cuántas vuelven a salir con su mismo folio', () => {
    expect(avisoAlResolver(false, { documentosALaCola: 3, documentosRechazados: 0 }, 'boleta')).toEqual({
      texto: 'Las 3 boletas vuelven a salir con su mismo folio en unos minutos.',
      tono: 'ok',
    })
    expect(avisoAlResolver(false, { documentosALaCola: 1, documentosRechazados: 0 }, 'boleta').texto).toBe(
      '1 boleta vuelve a salir con su mismo folio en unos minutos.',
    )
  })

  it('si alguna quedó rechazada, lo dice y pide reemitirla', () => {
    const aviso = avisoAlResolver(false, { documentosALaCola: 0, documentosRechazados: 2 }, 'boleta')
    expect(aviso.texto).toBe('2 boletas quedaron rechazadas: el SII no las recibió cuatro veces. Reemítelas.')
    expect(aviso.tono).toBe('error')
  })

  it('"Sí llegó" vuelve a consultar', () => {
    expect(avisoAlResolver(true, {}, 'boleta')).toEqual({ texto: LISTO_SE_VUELVE_A_CONSULTAR, tono: 'ok' })
  })

  it('el 409 muestra el mensaje del servidor y deja solo "Volver a consultar"', () => {
    const e = new RespuestaConError('El sobre ya no está en revisión.', 409, { code: 'TRANSICION_SOBRE_INVALIDA' })
    expect(errorAlResolver(e)).toEqual({ texto: 'El sobre ya no está en revisión.', yaNoEstaEnRevision: true })
    expect(errorAlResolver(new Error('Sin conexión'))).toEqual({ texto: 'Sin conexión', yaNoEstaEnRevision: false })
  })
})
