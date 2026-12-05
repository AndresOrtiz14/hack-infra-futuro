import { describe, expect, it } from 'vitest'
import { avisoDeFoliosDeOtroRut, tipoDeDocumentoDelCaf } from './caf'

/**
 * QUÉ DOCUMENTO ES ESTE ARCHIVO DE FOLIOS.
 *
 * Saberlo por el archivo le saca un paso al comerciante y le saca la
 * posibilidad de equivocarse: en el menú los documentos tienen nombre, y en el
 * archivo del SII tienen número, así que elegir el equivocado era fácil y el
 * error que salía después hablaba de códigos que él nunca vio.
 */
describe('El tipo de documento del CAF', () => {
  const caf = (td: string) =>
    `<AUTORIZACION><CAF version="1.0"><DA><RE>76123456-0</RE><TD>${td}</TD><RNG><D>1</D><H>50</H></RNG></DA></CAF></AUTORIZACION>`

  it('reconoce la boleta y la factura, que son los dos de todos los días', () => {
    expect(tipoDeDocumentoDelCaf(caf('39'))).toBe(39)
    expect(tipoDeDocumentoDelCaf(caf('33'))).toBe(33)
  })

  it('aguanta el archivo con saltos de línea y sangría, que es como viene', () => {
    expect(tipoDeDocumentoDelCaf('<DA>\n  <TD> 52 </TD>\n</DA>')).toBe(52)
  })

  it('SI EL ARCHIVO NO LO DICE, NO INVENTA UN TIPO', () => {
    // Devolver 39 por defecto sería peor que preguntar: cargaría folios de
    // boleta cuando el archivo era de otra cosa, y eso se descubre al emitir.
    expect(tipoDeDocumentoDelCaf('<DA><RE>76123456-0</RE></DA>')).toBeNull()
    expect(tipoDeDocumentoDelCaf('')).toBeNull()
  })

  it('un archivo que no es un CAF tampoco da un tipo', () => {
    expect(tipoDeDocumentoDelCaf('esto es cualquier cosa')).toBeNull()
    expect(tipoDeDocumentoDelCaf('<TD>0</TD>')).toBeNull()
  })
})

describe('Los folios de otro RUT', () => {
  it('el servidor de antes los guardaba y solo avisaba: se dice con los dos RUT', () => {
    expect(avisoDeFoliosDeOtroRut({ rutNoCoincide: true, rutEmisor: '90749000-9' }, '76123456-0')).toContain(
      'Estos folios son del RUT 90749000-9 y tu negocio es el RUT 76123456-0',
    )
  })

  it('sin saber el RUT del negocio igual se avisa', () => {
    expect(avisoDeFoliosDeOtroRut({ rutNoCoincide: true, rutEmisor: null })).toContain('de otro RUT')
  })

  it('los folios propios no tienen nada que decir', () => {
    expect(avisoDeFoliosDeOtroRut({ rutNoCoincide: false, rutEmisor: '76123456-0' }, '76123456-0')).toBeNull()
    expect(avisoDeFoliosDeOtroRut({})).toBeNull()
  })
})
