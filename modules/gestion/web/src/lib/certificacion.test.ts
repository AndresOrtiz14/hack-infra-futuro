import { describe, expect, it } from 'vitest'
import type { Certificacion, EnvioDelSet } from '../api/certificacion'
import {
  ENLACES_DEL_SII,
  PASOS_DE_LA_GUIA,
  desdeCuandoAutorizado,
  estadoDelPaso,
  hoyEnChile,
  pasoQueSePuedeDeshacer,
  textoDelEnvio,
} from './certificacion'

const NADA: Certificacion = {
  yaAutorizado: false,
  empezada: false,
  pasoActual: 'postulado',
  postuladoEl: null,
  setPedidoEl: null,
  usaSistemaGratuito: null,
  foliosDePrueba: null,
  envios: [],
  envioAceptado: null,
  reporte: null,
  revisionPedidaEl: null,
  aprobadoEl: null,
  declaracionEl: null,
  desafiliadoEl: null,
  faltaParaElSet: [],
}

const ENVIO: EnvioDelSet = {
  trackId: '0258278896',
  desde: 1,
  hasta: 5,
  enviadoEl: '2026-09-18T15:00:00Z',
  estado: 'EPR',
  glosa: 'Envio Procesado',
  aceptados: 5,
  rechazados: 0,
  reparos: 0,
  consultadoEl: '2026-09-18T15:02:00Z',
}

describe('la guía para autorizarse ante el SII', () => {
  it('trae los ocho pasos, en orden, y todos los enlaces van al SII', () => {
    expect(PASOS_DE_LA_GUIA.map((p) => p.id)).toEqual([
      'postulado',
      'set_pedido',
      'folios_de_prueba',
      'set_emitido',
      'revision_pedida',
      'set_aprobado',
      'declaracion',
      'desafiliado',
    ])
    for (const url of Object.values(ENLACES_DEL_SII)) {
      expect(new URL(url).hostname.endsWith('sii.cl')).toBe(true)
    }
  })

  it('los folios de prueba se piden en el ambiente de pruebas, no en el de producción', () => {
    expect(new URL(ENLACES_DEL_SII.foliosDePrueba).hostname).toBe('maullin.sii.cl')
  })
})

describe('estadoDelPaso', () => {
  it('al empezar, el primero es el de ahora y el resto viene después', () => {
    expect(estadoDelPaso(NADA, 'postulado')).toBe('ahora')
    expect(estadoDelPaso(NADA, 'set_pedido')).toBe('despues')
  })

  it('lo que está antes del que toca, está hecho', () => {
    const c: Certificacion = { ...NADA, empezada: true, pasoActual: 'set_emitido', postuladoEl: '2026-09-10', setPedidoEl: 'x' }
    expect(estadoDelPaso(c, 'postulado')).toBe('hecho')
    expect(estadoDelPaso(c, 'folios_de_prueba')).toBe('hecho')
    expect(estadoDelPaso(c, 'set_emitido')).toBe('ahora')
  })

  it('la desafiliación no aplica al que no emite en el sistema gratuito', () => {
    expect(estadoDelPaso({ ...NADA, usaSistemaGratuito: false }, 'desafiliado')).toBe('no_aplica')
    expect(estadoDelPaso({ ...NADA, usaSistemaGratuito: true }, 'desafiliado')).toBe('despues')
  })

  it('un envío nuevo deja la revisión para después, aunque se hubiera marcado antes', () => {
    const c: Certificacion = { ...NADA, pasoActual: 'set_emitido', revisionPedidaEl: '2026-09-18T15:00:00Z' }
    expect(estadoDelPaso(c, 'revision_pedida')).toBe('despues')
  })

  it('completa, todo está hecho salvo lo que no aplica', () => {
    const c: Certificacion = { ...NADA, pasoActual: 'completa', usaSistemaGratuito: false }
    expect(estadoDelPaso(c, 'declaracion')).toBe('hecho')
    expect(estadoDelPaso(c, 'desafiliado')).toBe('no_aplica')
  })
})

describe('pasoQueSePuedeDeshacer', () => {
  it('es el marcado justo antes del que toca', () => {
    const c: Certificacion = { ...NADA, pasoActual: 'folios_de_prueba', postuladoEl: '2026-09-10', setPedidoEl: 'x' }
    expect(pasoQueSePuedeDeshacer(c)).toBe('set_pedido')
  })

  it('no hay nada que deshacer si lo anterior lo hizo HiGestio', () => {
    const c: Certificacion = {
      ...NADA,
      pasoActual: 'revision_pedida',
      postuladoEl: '2026-09-10',
      setPedidoEl: 'x',
      envioAceptado: ENVIO,
      reporte: { trackId: '1', dia: '2026-09-18', secuencia: 1, enviadoEl: 'x' },
    }
    expect(pasoQueSePuedeDeshacer(c)).toBeNull()
  })

  it('completa, se deshace la declaración si no aplicaba desafiliarse', () => {
    const c: Certificacion = { ...NADA, pasoActual: 'completa', usaSistemaGratuito: false, declaracionEl: 'x' }
    expect(pasoQueSePuedeDeshacer(c)).toBe('declaracion')
  })
})

describe('textoDelEnvio', () => {
  it('las cinco recibidas sin rechazos es la buena noticia', () => {
    expect(textoDelEnvio(ENVIO)).toEqual({ texto: 'El SII recibió las 5 boletas sin rechazos.', tono: 'green' })
  })

  it('dice cuántas rechazó', () => {
    expect(textoDelEnvio({ ...ENVIO, aceptados: 3, rechazados: 2 }).texto).toBe('El SII rechazó 2 de las 5 boletas.')
  })

  it('antes de preguntar, dice que falta preguntar', () => {
    expect(textoDelEnvio({ ...ENVIO, estado: null }).tono).toBe('gray')
  })

  it('un rechazo del envío entero trae la glosa', () => {
    expect(textoDelEnvio({ ...ENVIO, estado: 'RFR', glosa: 'Rechazado por error en firma' }).texto).toBe(
      'El SII rechazó el envío: Rechazado por error en firma.',
    )
  })
})

describe('las fechas', () => {
  it('la autorización rige desde el día 1 del mes de la declaración, en hora chilena', () => {
    // 1 de octubre a las 02:00 UTC es 30 de septiembre en Chile.
    expect(desdeCuandoAutorizado('2026-10-01T02:00:00Z')).toBe('desde el 1 de septiembre de 2026')
  })

  it('hoy en Chile, aunque en UTC ya sea mañana', () => {
    expect(hoyEnChile(new Date('2026-09-19T01:30:00Z'))).toBe('2026-09-18')
  })
})
