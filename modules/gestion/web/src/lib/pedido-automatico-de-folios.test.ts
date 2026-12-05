import { describe, expect, it } from 'vitest'
import {
  AVISO_AL_ENCENDER,
  avisoAlGuardar,
  avisoDeDetenido,
  avisoDeFallos,
  cuandoEnChile,
  cuantosQuedan,
  estadoDelUltimoIntento,
  estimacion,
  formularioDe,
  hayCambios,
  leerCantidadDelPedido,
  loQueSeGuarda,
  loQueVaAPasar,
  nombreDeLaFrecuencia,
  opcionesDeFrecuencia,
  ordenarPedidos,
  pideConfirmacion,
  textoDeApagado,
  textoDeProximaRevision,
  type PedidoAutomatico,
} from './pedido-automatico-de-folios'

/** El ejemplo del contrato: boleta, 300 cada semana, 640 usados en el mes. */
function pedido(cambios: Partial<PedidoAutomatico> = {}): PedidoAutomatico {
  return {
    tipoDte: 39,
    activo: true,
    cantidad: 300,
    cadaDias: 7,
    disponibles: 120,
    usadosUltimos30Dias: 640,
    proximaRevision: '2026-10-18T03:40:00.000Z',
    detenido: false,
    fallosSeguidos: 0,
    ultimoIntento: { en: '2026-10-11T03:40:00.000Z', resultado: 'pedido', desde: 1201, hasta: 1500, mensaje: null },
    ...cambios,
  }
}

/** Domingo 11-10-2026 a mediodía en Chile. */
const AHORA = new Date('2026-10-11T15:00:00.000Z')

describe('La frase de lo que va a pasar', () => {
  it('cuenta la regla con los valores elegidos', () => {
    expect(loQueVaAPasar({ tipoDte: 39, cantidad: 300, cadaDias: 7 })).toBe(
      'Cada semana miramos cuántos folios de boleta te quedan. Si quedan menos de 300, le pedimos 300 al SII. ' +
        'Si se están por acabar antes, los pedimos al tiro.',
    )
  })

  it('escribe los miles como se leen acá y nombra la frecuencia elegida', () => {
    const frase = loQueVaAPasar({ tipoDte: 33, cantidad: 1000, cadaDias: 1 })
    expect(frase.startsWith('Todos los días miramos cuántos folios de factura')).toBe(true)
    expect(frase).toContain('Si quedan menos de 1.000, le pedimos 1.000 al SII.')
  })

  it('con un folio no dice "menos de 1"', () => {
    expect(loQueVaAPasar({ tipoDte: 39, cantidad: 1, cadaDias: 7 })).toContain('Si no te queda ninguno, le pedimos 1 al SII.')
  })

  it('apagado dice que se piden a mano', () => {
    expect(textoDeApagado(61)).toBe('Apagado: los folios de nota de crédito se piden a mano.')
  })
})

describe('Las frecuencias', () => {
  it('tienen el nombre del mostrador', () => {
    expect([1, 7, 15, 30].map(nombreDeLaFrecuencia)).toEqual(['Todos los días', 'Cada semana', 'Cada 15 días', 'Cada mes'])
  })

  it('una que no es de las cuatro se suma al selector, para que guardar no la cambie sola', () => {
    expect(opcionesDeFrecuencia(7).map((f) => f.cadaDias)).toEqual([1, 7, 15, 30])
    expect(opcionesDeFrecuencia(3).map((f) => f.cadaDias)).toEqual([1, 3, 7, 15, 30])
    expect(opcionesDeFrecuencia(3)[1].nombre).toBe('Cada 3 días')
  })
})

describe('Para cuántos días alcanza', () => {
  it('sale del consumo del último mes', () => {
    const e = estimacion({ cantidad: 300, cadaDias: 7, usadosUltimos30Dias: 640 })
    expect(e?.frase).toBe('Con lo que vendes (640 en el último mes), 300 folios te alcanzan para unos 14 días.')
    expect(e?.advertencia).toBeNull()
  })

  it('SIN CONSUMO MEDIDO NO SE INVENTA: ni con cero ventas ni sin el dato', () => {
    expect(estimacion({ cantidad: 300, cadaDias: 7, usadosUltimos30Dias: 0 })).toBeNull()
    expect(estimacion({ cantidad: 300, cadaDias: 7, usadosUltimos30Dias: null })).toBeNull()
    expect(estimacion({ cantidad: 300, cadaDias: 7, usadosUltimos30Dias: undefined })).toBeNull()
  })

  it('más de seis meses: AVISA QUE VENCEN y que los que sobren se pierden', () => {
    const e = estimacion({ cantidad: 5000, cadaDias: 30, usadosUltimos30Dias: 300 })
    expect(e?.frase).toContain('te alcanzan para más de 6 meses')
    expect(e?.advertencia?.tono).toBe('alerta')
    expect(e?.advertencia?.texto).toContain('vencen a los 6 meses')
    expect(e?.advertencia?.texto).toContain('se pierden')
  })

  it('justo seis meses todavía no avisa', () => {
    expect(estimacion({ cantidad: 1800, cadaDias: 30, usadosUltimos30Dias: 300 })?.advertencia).toBeNull()
  })

  it('menos que el tiempo entre revisiones: aviso suave de pedidos urgentes', () => {
    const e = estimacion({ cantidad: 100, cadaDias: 15, usadosUltimos30Dias: 640 })
    expect(e?.frase).toContain('100 folios te alcanzan para unos 4 días')
    expect(e?.advertencia?.tono).toBe('suave')
    expect(e?.advertencia?.texto).toContain('pedidos urgentes')
  })

  it('las duraciones largas van en meses y las cortas no dicen cero', () => {
    expect(estimacion({ cantidad: 1000, cadaDias: 7, usadosUltimos30Dias: 300 })?.frase).toContain('para unos 3 meses')
    expect(estimacion({ cantidad: 10, cadaDias: 1, usadosUltimos30Dias: 640 })?.frase).toContain('para menos de un día')
    expect(estimacion({ cantidad: 20, cadaDias: 1, usadosUltimos30Dias: 600 })?.frase).toContain('para un día')
  })

  it('un folio va en singular', () => {
    expect(estimacion({ cantidad: 1, cadaDias: 1, usadosUltimos30Dias: 3 })?.frase).toContain('1 folio te alcanza para')
  })
})

describe('Lo que escribe el dueño', () => {
  it('acepta "1.000" y respeta el tope del servidor', () => {
    expect(leerCantidadDelPedido('1.000')).toEqual({ cantidad: 1000, error: null })
    expect(leerCantidadDelPedido('5.000').cantidad).toBe(5000)
    expect(leerCantidadDelPedido('5.001')).toEqual({ cantidad: null, error: 'Son 5.000 como máximo cada vez' })
  })

  it('no deja cero, decimales ni vacío', () => {
    for (const texto of ['0', '2,5', '', 'cien']) expect(leerCantidadDelPedido(texto).cantidad).toBeNull()
  })

  it('el formulario arranca con lo guardado, con los miles escritos', () => {
    expect(formularioDe(pedido({ cantidad: 1000 }))).toEqual({ activo: true, cantidad: '1.000', cadaDias: 7 })
  })

  it('"1.000" y "1000" no son un cambio; otra frecuencia o apagarlo sí', () => {
    const p = pedido({ cantidad: 1000 })
    expect(hayCambios(p, { activo: true, cantidad: '1000', cadaDias: 7 })).toBe(false)
    expect(hayCambios(p, { activo: true, cantidad: '1.000', cadaDias: 15 })).toBe(true)
    expect(hayCambios(p, { activo: false, cantidad: '1.000', cadaDias: 7 })).toBe(true)
    expect(hayCambios(p, { activo: true, cantidad: '1.0', cadaDias: 7 })).toBe(true)
  })

  it('encendido, una cantidad que no sirve no se guarda y dice por qué', () => {
    expect(loQueSeGuarda(pedido(), { activo: true, cantidad: '9.000', cadaDias: 7 })).toEqual({
      cambio: null,
      error: 'Son 5.000 como máximo cada vez',
    })
  })

  it('APAGARLO NO SE TRABA por un número mal escrito: se deja la cantidad guardada', () => {
    expect(loQueSeGuarda(pedido(), { activo: false, cantidad: 'abc', cadaDias: 7 })).toEqual({
      cambio: { activo: false, cantidad: 300, cadaDias: 7 },
      error: null,
    })
  })

  it('manda lo elegido, en números', () => {
    expect(loQueSeGuarda(pedido(), { activo: true, cantidad: '1.500', cadaDias: 15 }).cambio).toEqual({
      activo: true,
      cantidad: 1500,
      cadaDias: 15,
    })
  })
})

describe('La confirmación', () => {
  it('ENCENDER PREGUNTA ANTES; apagar o cambiar lo encendido, no', () => {
    expect(pideConfirmacion(pedido({ activo: false }), { activo: true, cantidad: '300', cadaDias: 7 })).toBe(true)
    expect(pideConfirmacion(pedido({ activo: true }), { activo: false, cantidad: '300', cadaDias: 7 })).toBe(false)
    expect(pideConfirmacion(pedido({ activo: true }), { activo: true, cantidad: '500', cadaDias: 7 })).toBe(false)
  })

  it('dice que es a nombre del negocio y que no se devuelve', () => {
    expect(AVISO_AL_ENCENDER).toContain('a nombre de tu negocio')
    expect(AVISO_AL_ENCENDER).toContain('no se puede devolver')
  })
})

describe('Las fechas van en hora de Chile', () => {
  it('el último intento, con día y hora de acá (03:40 UTC son las 00:40 en octubre)', () => {
    expect(cuandoEnChile('2026-10-11T03:40:00.000Z', AHORA)).toBe('11-10 a las 00:40')
  })

  it('en invierno Chile va cuatro horas atrás', () => {
    expect(cuandoEnChile('2026-07-01T04:05:00.000Z', AHORA)).toBe('01-07 a las 00:05')
  })

  it('con el año solo si no es este', () => {
    expect(cuandoEnChile('2025-12-30T15:00:00.000Z', AHORA)).toBe('30-12-2025 a las 12:00')
  })

  it('la próxima revisión, con el día de la semana', () => {
    expect(textoDeProximaRevision('2026-10-18T03:40:00.000Z', AHORA)).toBe('Próxima revisión: domingo 18-10')
    expect(textoDeProximaRevision('2026-10-14T03:40:00.000Z', AHORA)).toBe('Próxima revisión: miércoles 14-10')
  })

  it('hoy y mañana se dicen así, y una atrasada es hoy', () => {
    expect(textoDeProximaRevision('2026-10-12T03:40:00.000Z', AHORA)).toBe('Próxima revisión: mañana')
    expect(textoDeProximaRevision('2026-10-11T20:00:00.000Z', AHORA)).toBe('Próxima revisión: hoy')
    expect(textoDeProximaRevision('2026-10-09T03:40:00.000Z', AHORA)).toBe('Próxima revisión: hoy')
  })

  it('sin revisión programada no dice nada', () => {
    expect(textoDeProximaRevision(null, AHORA)).toBeNull()
  })
})

describe('El estado', () => {
  it('el pedido que resultó dice cuándo y qué rango entregó el SII', () => {
    expect(estadoDelUltimoIntento(pedido().ultimoIntento, AHORA)).toEqual({
      tono: 'ok',
      texto: 'Último pedido: 11-10 a las 00:40, del 1.201 al 1.500.',
      detalle: null,
    })
  })

  it('el que no resultó dice el motivo del SII', () => {
    const estado = estadoDelUltimoIntento(
      {
        en: '2026-10-11T03:40:00.000Z',
        resultado: 'rechazado',
        desde: null,
        hasta: null,
        mensaje: 'El contribuyente no está autorizado para emitir boleta electrónica.',
      },
      AHORA,
    )
    expect(estado).toEqual({
      tono: 'error',
      texto: 'No se pudo: El contribuyente no está autorizado para emitir boleta electrónica.',
      detalle: 'Intento del 11-10 a las 00:40.',
    })
  })

  it('sin motivo escrito no deja la frase colgando', () => {
    const base = { en: '2026-10-11T03:40:00.000Z', desde: null, hasta: null, mensaje: null }
    expect(estadoDelUltimoIntento({ ...base, resultado: 'error' }, AHORA)?.texto).toBe(
      'No se pudo: no pudimos conectarnos con el SII.',
    )
    expect(estadoDelUltimoIntento({ ...base, resultado: 'rechazado' }, AHORA)?.texto).toContain('el SII no entregó')
  })

  it('nunca intentó: no hay estado', () => {
    expect(estadoDelUltimoIntento(null, AHORA)).toBeNull()
  })

  it('DETENIDO: avisa que ya no pide y cómo se destraba', () => {
    const aviso = avisoDeDetenido(pedido({ detenido: true, fallosSeguidos: 3 }))
    expect(aviso).toContain('falló 3 veces seguidas')
    expect(aviso).toContain('vuelve a guardar')
    expect(avisoDeDetenido(pedido())).toBeNull()
    // Apagado no hay nada detenido que destrabar.
    expect(avisoDeDetenido(pedido({ activo: false, detenido: true }))).toBeNull()
  })

  it('DETENIDO por un rango que el SII asignó y no quedó cargado: no dice que falló tres veces', () => {
    const aviso = avisoDeDetenido(
      pedido({
        detenido: true,
        fallosSeguidos: 3,
        ultimoIntento: { en: '2026-10-11T03:40:00.000Z', resultado: 'error', desde: 1201, hasta: 1500, mensaje: 'x' },
      }),
    )
    expect(aviso).toContain('asignó folios que no quedaron cargados')
    expect(aviso).not.toContain('veces')
  })

  it('al que no es administrador no le pide guardar, que no puede: le dice a quién avisarle', () => {
    const aviso = avisoDeDetenido(pedido({ detenido: true, fallosSeguidos: 3 }), false)
    expect(aviso).toContain('Avísale a un administrador')
    expect(aviso).not.toContain('vuelve a guardar')
    expect(avisoDeFallos(pedido({ fallosSeguidos: 2 }), false)).toBe(
      'Si falla una vez más, se detiene hasta que un administrador lo vuelva a guardar.',
    )
  })

  it('antes de detenerse dice cuántas veces más puede fallar', () => {
    expect(avisoDeFallos(pedido({ fallosSeguidos: 1 }))).toBe('Si falla 2 veces más, se detiene hasta que vuelvas a guardar.')
    expect(avisoDeFallos(pedido({ fallosSeguidos: 2 }))).toBe('Si falla una vez más, se detiene hasta que vuelvas a guardar.')
    expect(avisoDeFallos(pedido({ fallosSeguidos: 0 }))).toBeNull()
    expect(avisoDeFallos(pedido({ fallosSeguidos: 3, detenido: true }))).toBeNull()
  })

  it('cuántos quedan, en singular y en cero', () => {
    expect(cuantosQuedan(120)).toBe('Quedan 120 folios')
    expect(cuantosQuedan(1)).toBe('Queda 1 folio')
    expect(cuantosQuedan(0)).toBe('No quedan folios')
    expect(cuantosQuedan(1500)).toBe('Quedan 1.500 folios')
  })
})

describe('La lista', () => {
  it('la boleta va primero, después en el orden de siempre, y lo desconocido al final', () => {
    const tipos = ordenarPedidos([33, 61, 46, 39, 41].map((tipoDte) => ({ tipoDte }))).map((p) => p.tipoDte)
    expect(tipos).toEqual([39, 41, 33, 61, 46])
  })

  it('al guardar dice cómo quedó', () => {
    expect(avisoAlGuardar(39, { activo: true, cantidad: 300, cadaDias: 7 })).toBe(
      'Listo. Cada semana revisamos tus folios de boleta.',
    )
    expect(avisoAlGuardar(33, { activo: false, cantidad: 300, cadaDias: 7 })).toBe(
      'Listo. Los folios de factura se piden a mano.',
    )
  })
})
