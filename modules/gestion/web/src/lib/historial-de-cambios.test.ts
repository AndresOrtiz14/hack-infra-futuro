import { describe, expect, it } from 'vitest'
import { SinConexionError, TiempoAgotadoError } from '../api/errores'
import { conDetalle } from '../api/error-con-detalle'
import {
  accionEnPalabras,
  ENTIDADES,
  historialDesdeError,
  historialDesdeRespuesta,
  loQuePaso,
  queEnPalabras,
  quienYDonde,
  TIPOS_DE_LA_BITACORA,
} from './historial-de-cambios'

describe('historial de cambios en palabras', () => {
  it('una lista vacía no es una falla: dice que todavía no hay cambios', () => {
    expect(historialDesdeRespuesta([])).toEqual({
      tipo: 'aviso',
      texto: 'Todavía no hay cambios anotados.',
      reintentar: false,
    })
  })

  it('una respuesta sin cuerpo o que no es lista se trata como vacía', () => {
    expect(historialDesdeRespuesta(undefined).tipo).toBe('aviso')
    expect(historialDesdeRespuesta({ items: [] }).tipo).toBe('aviso')
  })

  it('con registros, los muestra', () => {
    const r = { id: '1', accion: 'editar', detalle: '', occurredOn: '2026-10-01T10:00:00Z' }
    expect(historialDesdeRespuesta([r])).toEqual({ tipo: 'registros', registros: [r] })
  })

  it('un 403 dice que no se lo dieron, sin ofrecer reintentar', () => {
    const e = conDetalle(new Error('No tienes acceso'), 403, null)
    const h = historialDesdeError(e)
    expect(h).toMatchObject({ tipo: 'aviso', reintentar: false })
    expect(h.tipo === 'aviso' && h.texto).toMatch(/Pídeselo al administrador/)
  })

  it('un 403 porque el negocio lo apagó o no está en su plan dice eso, con el texto del servidor', () => {
    for (const codigo of ['MODULO_APAGADO', 'MODULO_FUERA_DEL_PLAN']) {
      const texto = 'El módulo Auditoría está apagado en tu negocio.'
      const h = historialDesdeError(conDetalle(new Error(texto), 403, codigo))
      expect(h).toEqual({ tipo: 'aviso', texto, reintentar: false })
    }
  })

  it('un 404 dice que el negocio no tiene el historial encendido', () => {
    const h = historialDesdeError(conDetalle(new Error('x'), 404, null))
    expect(h).toEqual({
      tipo: 'aviso',
      texto: 'Este negocio no tiene encendido el historial de cambios.',
      reintentar: false,
    })
  })

  it('si el servidor no contesta a tiempo o no hay conexión, ofrece reintentar', () => {
    expect(historialDesdeError(new TiempoAgotadoError())).toMatchObject({ reintentar: true })
    expect(historialDesdeError(new SinConexionError())).toMatchObject({ reintentar: true })
    expect(historialDesdeError(conDetalle(new Error('x'), 500, null))).toMatchObject({ reintentar: true })
  })

  it('la acción sale en palabras y una desconocida se deja tal cual', () => {
    expect(accionEnPalabras('anular')).toBe('Se anuló')
    expect(accionEnPalabras('fiscal')).toBe('Trámite con el SII')
    expect(accionEnPalabras('algo_nuevo')).toBe('algo_nuevo')
  })
})

describe('quién, dónde y qué', () => {
  it('dice la persona y el local en una línea', () => {
    expect(quienYDonde({ usuarioNombre: 'María Pérez', sucursalNombre: 'Local Centro' })).toBe('María Pérez · Local Centro')
  })

  it('sin local, solo la persona; sin persona, el sistema', () => {
    expect(quienYDonde({ usuarioNombre: 'María Pérez', sucursalNombre: null })).toBe('María Pérez')
    expect(quienYDonde({ usuarioNombre: null, sucursalNombre: 'Local Centro' })).toBe('El sistema · Local Centro')
  })

  it('el SII figura como el SII', () => {
    expect(quienYDonde({ usuarioNombre: 'SII' })).toBe('SII')
  })

  it('lo que pasó: el detalle si viene, si no la clave en palabras, si no la acción', () => {
    expect(loQuePaso({ detalle: 'Sacó $12.500 del cajón: gásfiter', que: 'caja.retiro', accion: 'otro' })).toBe(
      'Sacó $12.500 del cajón: gásfiter',
    )
    expect(loQuePaso({ detalle: '', que: 'caja.retiro', accion: 'otro' })).toBe('Sacó plata')
    expect(loQuePaso({ detalle: '', que: null, accion: 'anular' })).toBe('Se anuló')
  })

  // Auditoría 19-10: lo que se hace con las personas queda en la bitácora.
  it('lo que se hace con las personas se dice en palabras', () => {
    expect(queEnPalabras('usuario.clave', 'editar')).toBe('Le puso una clave nueva a una persona')
    expect(queEnPalabras('usuario.permisos', 'editar')).toBe('Cambió los permisos de una persona')
    expect(queEnPalabras('usuario.degradado', 'editar')).toBe('Le quitó el rol de administrador a una persona')
  })

  it('lo de Configuración y el plan también, y se puede filtrar por eso', () => {
    expect(queEnPalabras('config.alcohol', 'editar')).toBe('Cambió el horario de alcohol')
    expect(queEnPalabras('plan.cancelado', 'estado')).toBe('Canceló el plan')
    // Re-auditoría del 19-10: los locales y los trámites con el SII.
    expect(queEnPalabras('local.corregido', 'editar')).toBe('Corrigió los datos de un local')
    expect(queEnPalabras('local.cerrado', 'estado')).toBe('Cerró un local')
    expect(queEnPalabras('local.reabierto', 'estado')).toBe('Reabrió un local')
    expect(queEnPalabras('sii.folios-pedidos', 'fiscal')).toBe('Pidió folios al SII')
    expect(queEnPalabras('sii.folios-cargados', 'fiscal')).toBe('Cargó un archivo de folios a mano')
    expect(queEnPalabras('sii.certificado', 'fiscal')).toBe('Cambió el certificado digital')
    expect(TIPOS_DE_LA_BITACORA.map((t) => t.valor)).toEqual(expect.arrayContaining(['config', 'plan']))
  })

  it('emitir las ventas que quedaron sin boleta se lee en palabras', () => {
    expect(loQuePaso({ detalle: '', que: 'venta.boletas-emitidas', accion: 'fiscal' })).toBe(
      'Emitió ventas que habían quedado sin boleta',
    )
  })

  it('una clave nueva que la pantalla no conoce cae a la acción, no a la clave cruda', () => {
    expect(queEnPalabras('algo.nuevo', 'editar')).toBe('Se editó')
  })

  it('las fichas se escriben en minúsculas, como las guarda el servidor', () => {
    for (const entidad of Object.values(ENTIDADES)) {
      expect(entidad).toBe(entidad.toLowerCase())
    }
    expect(ENTIDADES.venta).toBe('venta')
  })

  it('cada tipo del filtro es un grupo, sin punto', () => {
    expect(TIPOS_DE_LA_BITACORA.filter((t) => t.valor.includes('.'))).toEqual([])
  })
})


describe('el rastro del mostrador y de los encargos, en palabras', () => {
  it('cada clave nueva tiene su frase', () => {
    expect(queEnPalabras('mostrador.cuenta-vaciada', 'eliminar')).toBe('Vació una cuenta sin cobrarla')
    expect(queEnPalabras('mostrador.renglon-quitado', 'eliminar')).toBe('Quitó un producto de la cuenta')
    expect(queEnPalabras('mostrador.descuento-autorizado', 'editar')).toBe('Autorizó un descuento sobre el tope')
    expect(queEnPalabras('encargo.abono', 'cobro')).toBe('Dejó otro abono de un encargo')
    expect(queEnPalabras('encargo.anulado', 'anular')).toBe('Anuló un encargo')
    expect(queEnPalabras('config.tope-descuento', 'editar')).toBe('Cambió el tope del descuento a mano')
  })

  it('el filtro de la bitácora los ofrece', () => {
    expect(TIPOS_DE_LA_BITACORA.map((t) => t.valor)).toEqual(expect.arrayContaining(['mostrador', 'encargo']))
  })
})

describe('lo nuevo de caja y fiado en la bitácora', () => {
  it('cada acción nueva se lee en palabras, no como su clave', () => {
    for (const que of [
      'caja.ajuste',
      'caja.ajuste-anulado',
      'caja.movimiento',
      'caja.transferencia',
      'caja.cuenta-desactivada',
      'fiado.rebaja',
      'fiado.deuda-anterior',
      'fiado.tope',
    ]) {
      expect(queEnPalabras(que, 'otro')).not.toBe('Otro cambio')
    }
  })
})

describe('lo nuevo de las recargas en la bitácora', () => {
  it('se lee en palabras y tiene su filtro', () => {
    expect(queEnPalabras('servicios.operacion-anulada', 'otro')).toBe('Anuló una recarga o un pago de cuenta')
    expect(TIPOS_DE_LA_BITACORA.map((t) => t.valor)).toContain('servicios')
    // El salón salió de HiGestio con el restaurant: ya no tiene filtro propio.
    expect(TIPOS_DE_LA_BITACORA.map((t) => t.valor)).not.toContain('salon')
  })
})

describe('la factura que se le manda al cliente, en la bitácora', () => {
  it('se lee en palabras, salga o no salga', () => {
    expect(queEnPalabras('sii.enviado-al-cliente', 'fiscal')).toBe('Se le mandó una factura al cliente')
    expect(queEnPalabras('sii.enviado-al-cliente.intento', 'fiscal')).toBe('No se le pudo mandar una factura al cliente')
  })
})

// Revisión del 24-10-2026: dos claves del servidor sin frase, que el Excel
// mostraba como "Trámite con el SII" y "Se anuló".
describe('las claves que faltaban, y el título que manda el servidor', () => {
  it('revisar un envío con el SII y anular un depósito de tarjetas se leen en palabras', () => {
    expect(queEnPalabras('venta.envio-revisado', 'fiscal')).toBe('Revisó con el SII un envío sin respuesta')
    expect(queEnPalabras('caja.deposito-anulado', 'anular')).toBe('Anuló un depósito de la máquina de tarjetas')
  })

  it('el título del servidor manda; sin él, la frase de acá', () => {
    expect(queEnPalabras('clave.nueva', 'otro', 'Hizo algo nuevo')).toBe('Hizo algo nuevo')
    expect(queEnPalabras('caja.retiro', 'otro', null)).toBe('Sacó plata')
    expect(loQuePaso({ detalle: '', que: 'clave.nueva', accion: 'otro', titulo: 'Hizo algo nuevo' })).toBe('Hizo algo nuevo')
  })
})
