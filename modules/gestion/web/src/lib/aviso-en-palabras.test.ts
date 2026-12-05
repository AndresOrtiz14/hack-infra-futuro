import { describe, expect, it } from 'vitest'
import { avisoEnPalabras, ENLACE_A_LOS_ENVIOS_SIN_RESPUESTA, juntarRepetidos } from './aviso-en-palabras'

/** El texto tal cual lo arma el backend (on-evento-de-outbox-fracasado.handler.ts). */
function fracaso(evento: string, intentos: number, motivo: string) {
  return {
    titulo: 'Una operación quedó sin terminar',
    mensaje:
      `El sistema intentó completar "${evento}" ${intentos} ${intentos === 1 ? 'vez' : 'veces'} y no pudo: ${motivo} ` +
      'Revisa la causa y reinténtalo desde la bandeja de tareas fracasadas.',
  }
}

describe('avisoEnPalabras', () => {
  it('el aviso de los encargos de mañana lleva a Encargos', () => {
    const r = avisoEnPalabras({ titulo: 'Mañana se retiran 3 encargos en Casa matriz', mensaje: 'Marta: 1 Torta.' })
    expect(r.enlace).toEqual({ to: '/encargos', texto: 'Ver los encargos' })
  })

  it('el envío al SII sin respuesta lleva al Resumen, donde está "Revisar con el SII"', () => {
    const p = avisoEnPalabras({
      titulo: 'Un envío al SII quedó sin respuesta',
      mensaje: 'Salió el 19-10 a las 14:05 con 3 boletas y el SII no contestó si lo recibió.',
    })
    expect(p.enlace).toEqual({ to: '/', texto: 'Revisar con el SII' })
    expect(p.mensaje).toContain('3 boletas')
  })

  it('el envío que el SII no respondió lleva su ícono y a "Volver a consultar" del Resumen (F4.4)', () => {
    const p = avisoEnPalabras({
      tipo: 'envio_sin_veredicto',
      titulo: 'El SII no ha dicho si aceptó un envío',
      mensaje: 'Salió el 19-10 a las 14:05 con 3 boletas. El SII lo recibió, pero después de dos días...',
    })
    expect(p.enlace).toEqual({ to: ENLACE_A_LOS_ENVIOS_SIN_RESPUESTA, texto: 'Volver a consultar' })
    expect(ENLACE_A_LOS_ENVIOS_SIN_RESPUESTA).toBe('/#envios-sin-respuesta')
    expect(p.icono).toBe('alerta')
    expect(p.mensaje).toContain('3 boletas')
    // Por el tipo, aunque el título cambie en el servidor.
    expect(avisoEnPalabras({ tipo: 'envio_sin_veredicto', titulo: 'Otro título', mensaje: 'x' }).enlace?.texto).toBe('Volver a consultar')
    // Los demás avisos no llevan ícono.
    expect(avisoEnPalabras({ titulo: 'Mañana se retiran 3 encargos', mensaje: 'x' }).icono).toBeUndefined()
  })

  it('el envío que el SII contestó y quedó para revisión lleva a "Revisar el envío", no a "Volver a consultar" (R1.5)', () => {
    const p = avisoEnPalabras({
      tipo: 'envio_sin_veredicto',
      titulo: 'Hay que revisar un envío al SII',
      mensaje: 'Salió el 19-10 a las 14:05 con 3 boletas y el SII contestó "Envio con reparos".',
    })
    expect(p.enlace).toEqual({ to: ENLACE_A_LOS_ENVIOS_SIN_RESPUESTA, texto: 'Revisar el envío' })
    expect(p.icono).toBe('alerta')
    expect(p.mensaje).toContain('Envio con reparos')
  })

  it('el aviso real de producción sin folios de boleta dice qué pasó y a dónde ir', () => {
    const r = avisoEnPalabras(fracaso('comprobante.emitido', 10, 'No hay un CAF vigente para el tipo de DTE 39'))
    expect(r.titulo).toBe('Una boleta no salió al SII: se acabaron los folios')
    expect(r.enlace?.to).toBe('/configuracion#sii')
    expect(`${r.titulo} ${r.mensaje}`).not.toMatch(/CAF|DTE|comprobante\.emitido|bandeja/)
  })

  it('dice que la venta que quedó sin boleta se emite después, no solo "las próximas"', () => {
    const r = avisoEnPalabras(fracaso('comprobante.emitido', 10, 'No hay un CAF vigente para el tipo de DTE 39'))
    expect(r.mensaje).toContain('emítela en Mis ventas con "Emitir la boleta ahora"')
    expect(r.mensaje).not.toContain('próximas ventas')
  })

  it('nombra la factura cuando el que falta es el folio de factura', () => {
    expect(avisoEnPalabras(fracaso('comprobante.emitido', 3, 'No hay un CAF vigente para el tipo de DTE 33')).titulo)
      .toBe('Una factura no salió al SII: se acabaron los folios')
  })

  it('lo que no se reconoce no se muestra crudo', () => {
    const r = avisoEnPalabras(fracaso('stock.descontado', 1, 'TypeError: cannot read properties of undefined'))
    expect(r.titulo).toBe('Algo no se terminó de guardar')
    expect(r.mensaje).toContain('1 vez')
    expect(r.mensaje).not.toMatch(/TypeError|stock\.descontado/)
  })

  it('el fin de la prueba sale en español y lleva a elegir el plan', () => {
    const r = avisoEnPalabras({ titulo: 'Tu periodo de prueba ha terminado', mensaje: 'El trial venció el 30-08-2026.' })
    expect(r.mensaje).toBe('Tu prueba venció el 30-08-2026. Para seguir vendiendo, elige tu plan.')
    expect(r.enlace?.to).toBe('/configuracion#plan')
  })

  it('los avisos que el servidor ya escribe en palabras del negocio conservan a dónde ir', () => {
    const folios = avisoEnPalabras({
      titulo: 'Una boleta no salió al SII: se acabaron los folios',
      mensaje: 'La venta quedó guardada y cobrada, pero sin su documento electrónico.',
    })
    expect(folios.enlace?.to).toBe('/configuracion#sii')
    expect(folios.mensaje).toBe('La venta quedó guardada y cobrada, pero sin su documento electrónico.')
    const prueba = avisoEnPalabras({ titulo: 'Se terminó tu prueba gratis', mensaje: 'Tu prueba venció el 30-08-2026. Para seguir vendiendo, elige tu plan.' })
    expect(prueba.enlace?.to).toBe('/configuracion#plan')
  })

  it('los avisos que no son de una tarea fracasada quedan como vienen', () => {
    const aviso = { titulo: 'Stock bajo', mensaje: 'Quedan 2 unidades de Malibu' }
    expect(avisoEnPalabras(aviso)).toEqual(aviso)
  })
})

describe('juntarRepetidos', () => {
  it('dos avisos iguales se ven una vez y Listo los marca a los dos', () => {
    const base = fracaso('comprobante.emitido', 10, 'No hay un CAF vigente para el tipo de DTE 39')
    const grupos = juntarRepetidos(
      [
        { id: 'a', ...base },
        { id: 'b', ...base },
        { id: 'c', titulo: 'Stock bajo', mensaje: 'Quedan 2' },
      ],
      avisoEnPalabras,
    )
    expect(grupos).toHaveLength(2)
    expect(grupos[0].ids).toEqual(['a', 'b'])
  })
})
