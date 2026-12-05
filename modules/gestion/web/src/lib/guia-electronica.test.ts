import { describe, expect, it } from 'vitest'
import { alGuardarLaGuia, avisoDeGuias, estadoAnteElSii } from './guia-electronica'

const dte = { dteId: 'd', tipoDte: 52, tipoDteDescripcion: 'Guía de despacho electrónica', folio: 12, estado: 'timbrado', trackId: null }

describe('La guía electrónica en la pantalla (24-10-2026)', () => {
  it('sin folios de guía dice que salen internas y lleva a pedirlos', () => {
    const aviso = avisoDeGuias({ electronica: false, motivo: 'sin_folios', foliosDisponibles: 0 })
    expect(aviso?.titulo).toBe('Tus guías salen internas, no van al SII')
    expect(aviso?.enlace).toEqual({ a: '/configuracion#sii', texto: 'Ir a pedir folios' })
  })

  it('con guías electrónicas, con la emisión apagada o con un servidor de antes, no avisa', () => {
    expect(avisoDeGuias({ electronica: true, motivo: null, foliosDisponibles: 10 })).toBeNull()
    expect(avisoDeGuias({ electronica: false, motivo: 'emision_apagada', foliosDisponibles: 10 })).toBeNull()
    expect(avisoDeGuias(null)).toBeNull()
  })

  it('cada guía dice cómo va ante el SII', () => {
    expect(estadoAnteElSii(dte)).toEqual({ texto: 'Guía electrónica N° 12, esperando la respuesta del SII', tono: 'gray' })
    expect(estadoAnteElSii({ ...dte, estado: 'aceptado' }).texto).toBe('Guía electrónica N° 12, aceptada por el SII')
    expect(estadoAnteElSii({ ...dte, estado: 'rechazado', motivoRechazo: 'RUT del receptor no válido' })).toEqual({
      texto: 'El SII no aceptó la guía N° 12: RUT del receptor no válido',
      tono: 'red',
    })
  })
})

describe('El libro de guías desde Para el contador', () => {
  it('es del mes en que empieza el período, dicho en palabras', async () => {
    const { mesDelLibro } = await import('./guia-electronica')
    expect(mesDelLibro('2026-10-01')).toEqual({ periodo: '2026-10', nombre: 'octubre de 2026' })
    expect(mesDelLibro('2026-09-15')).toEqual({ periodo: '2026-09', nombre: 'septiembre de 2026' })
    expect(mesDelLibro('')).toBeNull()
  })

  it('el número de la notificación es opcional, y si se escribe tiene que ser un número', async () => {
    const { folioDeLaNotificacion } = await import('./guia-electronica')
    expect(folioDeLaNotificacion('')).toBeUndefined()
    expect(folioDeLaNotificacion(' 3456 ')).toBe(3456)
    expect(folioDeLaNotificacion('N 34')).toBeNull()
    expect(folioDeLaNotificacion('0')).toBeNull()
  })
})

/**
 * #59 (revisión del 28-11-2026): al guardar decía "todavía no se manda al
 * SII" aunque el negocio tuviera folios de guía y la guía saliera al SII.
 */
describe('lo que dice al guardar una guía', () => {
  it('con folios de guía dice que se manda al SII', () => {
    const texto = alGuardarLaGuia({ electronica: true, motivo: null, foliosDisponibles: 10 }, 'la')
    expect(texto).toContain('se manda al SII como guía electrónica')
    expect(texto).not.toContain('no se manda')
    expect(texto.startsWith('Al guardarla')).toBe(true)
  })

  it('sin folios, con la emisión apagada o con un servidor de antes, dice que es interna', () => {
    for (const estado of [
      { electronica: false, motivo: 'sin_folios' as const, foliosDisponibles: 0 },
      { electronica: false, motivo: 'emision_apagada' as const, foliosDisponibles: 0 },
      null,
    ]) {
      expect(alGuardarLaGuia(estado, 'lo')).toBe(
        'Al guardarlo queda con su número y se descuenta del stock lo que sale. Es un documento interno: no se manda al SII.',
      )
    }
  })
})
