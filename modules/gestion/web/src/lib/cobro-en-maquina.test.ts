import { describe, expect, it } from 'vitest'
import type { CobroEnMaquina } from '../api/cobro-integrado'
import {
  PANTALLA_CERRADA,
  cobroEnMaquina,
  dondeSeCancela,
  esMaquinaConCobroPendiente,
  esMaquinaQueNoContesta,
  hayQuePreguntar,
  loQueSeVe,
  medioRealDelCobro,
  nuevoIdDeCobro,
  avisoConElMedioReal,
  seOfrece,
  textoDelPago,
  type Accion,
  type EstadoDeLaPantalla,
  type Evento,
} from './cobro-en-maquina'

/**
 * LA PANTALLA DE ESPERA, momento a momento.
 *
 * Es el cajero con cinco personas en la fila: apretó Tarjeta y mira la máquina.
 * Cada prueba es una cosa que le puede pasar, y lo que tiene que ver.
 */

const INTENTO = '6f1c2a3b-0000-4000-8000-000000000001'
const VENTA = 'venta-1'

function cobro(parcial: Partial<CobroEnMaquina> = {}): CobroEnMaquina {
  return {
    id: INTENTO,
    estado: 'pendiente',
    monto: 12990,
    terminal: { id: 'maquina-1', nombre: 'Caja 1' },
    motivo: null,
    codigo: null,
    dondeCancelar: null,
    tarjeta: null,
    autorizacion: null,
    venta: { id: VENTA, estado: 'borrador', tipoDocumento: 'boleta', folio: null },
    ...parcial,
  }
}

/** Aplica los eventos en orden, desde la pantalla cerrada. */
function tras(...eventos: Evento[]): EstadoDeLaPantalla {
  return eventos.reduce(cobroEnMaquina, PANTALLA_CERRADA)
}

const empezar: Evento = {
  tipo: 'empezar',
  intentoId: INTENTO,
  ventaId: VENTA,
  maquinaId: 'maquina-1',
  maquina: 'Caja 1',
  monto: 12990,
  documento: 'boleta',
}

const llega = (parcial: Partial<CobroEnMaquina>): Evento => ({ tipo: 'respuesta', cobro: cobro(parcial) })

const acciones = (e: EstadoDeLaPantalla): Accion[] => loQueSeVe(e).botones.map((b) => b.accion)

/** Lo que no se puede ofrecer mientras no se sepa si el cliente pagó (principio 4). */
const COBRAN_DE_NUEVO: Accion[] = ['intentar_de_nuevo', 'otra_forma', 'a_mano']

describe('apretar Tarjeta', () => {
  it('abre "Mandando a la máquina" con el monto y la máquina, y se puede cancelar acá', () => {
    const e = tras(empezar)
    expect(e.fase).toBe('mandando')
    expect(e.monto).toBe(12990)
    expect(e.maquina).toBe('Caja 1')
    expect(e.enviando).toBe(true)
    const vista = loQueSeVe(e)
    expect(vista.titulo).toBe('Mandando a la máquina')
    expect(acciones(e)).toEqual(['cancelar'])
    expect(vista.esc).toBe('cancelar')
  })

  it('no pisa un cobro que ya está en pantalla (doble toque)', () => {
    const e = tras(empezar, llega({ estado: 'en_terminal' }))
    expect(cobroEnMaquina(e, { ...empezar, intentoId: 'otro' })).toBe(e)
  })

  it('mientras el pedido va en el aire no se consulta: la respuesta del pedido es la primera noticia', () => {
    expect(hayQuePreguntar(tras(empezar))).toBe(false)
    expect(hayQuePreguntar(tras(empezar, llega({ estado: 'pendiente' })))).toBe(true)
  })

  it('un pedido que no vuelve no cuelga la pantalla: se empieza a preguntar igual, sin ofrecer cobrar de nuevo', () => {
    const e = tras(empezar, { tipo: 'pedido_demorado' })
    expect(e.fase).toBe('mandando')
    expect(hayQuePreguntar(e)).toBe(true)
    expect(acciones(e)).toEqual(['cancelar'])
    // Sobre un cobro que ya contestó no cambia nada.
    const vivo = tras(empezar, llega({ estado: 'en_terminal' }))
    expect(cobroEnMaquina(vivo, { tipo: 'pedido_demorado' })).toBe(vivo)
  })
})

describe('lo que va contestando el servidor', () => {
  it('en la máquina: "El cliente está pagando en la máquina" y cómo se cancela', () => {
    const e = tras(empezar, llega({ estado: 'en_terminal' }))
    expect(e.fase).toBe('en_la_maquina')
    expect(loQueSeVe(e).titulo).toBe('El cliente está pagando en la máquina')
    expect(acciones(e)).toEqual(['como_cancelo'])
    expect(dondeSeCancela(e)).toBe('en_la_maquina')
  })

  it('manda lo que dice el servidor sobre dónde se cancela', () => {
    const e = tras(empezar, llega({ estado: 'pendiente', dondeCancelar: 'en_la_maquina' }))
    expect(acciones(e)).toEqual(['como_cancelo'])
  })

  it('aprobado: dice qué se está emitiendo, sin botones, hasta que la venta sale', () => {
    const e = tras(empezar, llega({ estado: 'aprobado' }))
    const vista = loQueSeVe(e)
    expect(vista.titulo).toBe('Aprobado')
    expect(vista.frases).toEqual(['Emitiendo la boleta'])
    expect(vista.botones).toEqual([])
    expect(hayQuePreguntar(e)).toBe(true)
  })

  it('aprobado con la venta emitida: "Boleta emitida", la tarjeta, y se deja de preguntar', () => {
    const e = tras(
      empezar,
      llega({
        estado: 'aprobado',
        tarjeta: { marca: 'Visa', ultimos4: '4242', tipo: 'debito' },
        autorizacion: '123456',
        venta: { id: VENTA, estado: 'emitida', tipoDocumento: 'boleta', folio: 90063 },
      }),
    )
    const vista = loQueSeVe(e)
    expect(e.ventaEmitida).toBe(true)
    expect(vista.frases).toEqual(['Boleta emitida'])
    expect(vista.pago).toBe('Débito · Visa terminada en 4242 · Autorización 123456')
    expect(acciones(e)).toEqual(['listo'])
    expect(vista.esc).toBe('listo')
    expect(hayQuePreguntar(e)).toBe(false)
  })

  it('la venta aceptada por el SII (congelada) también cuenta como emitida', () => {
    const e = tras(empezar, llega({ estado: 'aprobado', venta: { id: VENTA, estado: 'congelada', tipoDocumento: 'factura', folio: 1 } }))
    expect(loQueSeVe(e).frases).toEqual(['Factura emitida'])
  })

  it('rechazado: el motivo tal como viene del servidor y las dos salidas grandes', () => {
    const e = tras(empezar, llega({ estado: 'en_terminal' }), llega({ estado: 'rechazado', motivo: 'Fondos insuficientes' }))
    const vista = loQueSeVe(e)
    expect(vista.titulo).toBe('Rechazado')
    expect(vista.frases).toEqual(['Fondos insuficientes'])
    expect(vista.botones.filter((b) => b.tipo !== 'enlace').map((b) => b.texto)).toEqual([
      'Intentar de nuevo',
      'Cobrar de otra forma',
    ])
    expect(hayQuePreguntar(e)).toBe(false)
  })

  it('rechazado sin motivo dice algo simple, no un vacío', () => {
    const e = tras(empezar, llega({ estado: 'rechazado' }))
    expect(loQueSeVe(e).frases).toEqual(['La máquina no aprobó el pago.'])
  })

  it('cancelado en la máquina por el cliente: lo dice y deja reintentar o cobrar de otra forma', () => {
    const e = tras(empezar, llega({ estado: 'en_terminal' }), llega({ estado: 'cancelado' }))
    expect(e.fase).toBe('rechazado')
    expect(loQueSeVe(e).titulo).toBe('Se canceló en la máquina')
    expect(acciones(e)).toContain('intentar_de_nuevo')
  })

  it('ignora la respuesta de otro cobro (uno viejo que llega tarde)', () => {
    const e = tras(empezar, llega({ estado: 'en_terminal' }))
    expect(cobroEnMaquina(e, { tipo: 'respuesta', cobro: cobro({ id: 'otro', estado: 'rechazado' }) })).toBe(e)
  })

  it('APROBADO ES PARA SIEMPRE: una consulta vieja que llega después no lo devuelve atrás', () => {
    const e = tras(empezar, llega({ estado: 'aprobado' }))
    expect(cobroEnMaquina(e, llega({ estado: 'en_terminal' })).fase).toBe('aprobado')
    expect(cobroEnMaquina(e, llega({ estado: 'sin_respuesta' })).fase).toBe('aprobado')
  })

  it('lo que terminó sin plata no lo reabre una consulta vieja que llega tarde', () => {
    const e = tras(empezar, llega({ estado: 'rechazado' }))
    expect(cobroEnMaquina(e, llega({ estado: 'en_terminal' }))).toBe(e)
  })

  it('un expirado que después sale aprobado, queda aprobado: el pago real manda', () => {
    const e = tras(empezar, llega({ estado: 'expirado' }), llega({ estado: 'aprobado' }))
    expect(e.fase).toBe('aprobado')
  })

  it('sin conexión avisa, pero no cambia la fase ni ofrece cobrar de nuevo', () => {
    const e = tras(empezar, llega({ estado: 'en_terminal' }), { tipo: 'sin_conexion' })
    expect(e.fase).toBe('en_la_maquina')
    expect(loQueSeVe(e).aviso).toBe('Sin conexión con el sistema: seguimos intentando.')
    expect(acciones(e).some((a) => COBRAN_DE_NUEVO.includes(a))).toBe(false)
    // Y en cuanto vuelve una respuesta, el aviso se va.
    expect(cobroEnMaquina(e, llega({ estado: 'en_terminal' })).sinConexion).toBe(false)
  })
})

describe('cancelar', () => {
  it('desde "Mandando": cancelado en el servidor, la pantalla vuelve sola a la cuenta', () => {
    const pidio = tras(empezar, llega({ estado: 'pendiente' }), { tipo: 'pedir_cancelar' })
    expect(pidio.ocupado).toBe('cancelando')
    expect(loQueSeVe(pidio).botones[0]).toMatchObject({ texto: 'Cancelando', ocupado: true, deshabilitado: true })
    // Mientras cancela no se consulta: la respuesta de la cancelación es la que manda.
    expect(hayQuePreguntar(pidio)).toBe(false)

    const e = cobroEnMaquina(pidio, { tipo: 'cancelacion', cobro: cobro({ estado: 'cancelado' }) })
    expect(e.fase).toBe('cancelado_aqui')
    expect(loQueSeVe(e)).toMatchObject({ titulo: 'Cobro cancelado', botones: [], esc: null })
  })

  it('409 CANCELAR_EN_LA_MAQUINA: ya llegó, se explica que se cancela en la máquina y se sigue esperando', () => {
    const e = tras(empezar, llega({ estado: 'pendiente' }), { tipo: 'pedir_cancelar' }, { tipo: 'cancelar_en_la_maquina' })
    expect(e.fase).toBe('en_la_maquina')
    expect(e.ocupado).toBeNull()
    expect(loQueSeVe(e).frases[0]).toBe('Ya llegó a la máquina, así que se cancela ahí: aprieta Cancelar o la tecla roja.')
    expect(acciones(e)).toEqual([])
    expect(hayQuePreguntar(e)).toBe(true)
    // Una consulta que todavía dice "pendiente" no vuelve a ofrecer cancelar acá.
    expect(dondeSeCancela(cobroEnMaquina(e, llega({ estado: 'pendiente' })))).toBe('en_la_maquina')
  })

  it('"¿Cómo lo cancelo?" explica y el botón se va', () => {
    const e = tras(empezar, llega({ estado: 'en_terminal' }), { tipo: 'ver_como_cancelar' })
    expect(loQueSeVe(e).frases).toEqual(['Se cancela en la máquina: aprieta Cancelar o la tecla roja.', 'Esta pantalla se actualiza sola.'])
    expect(acciones(e)).toEqual([])
  })

  it('si no se pudo cancelar y el cobro sigue igual, lo dice y vuelve a ofrecer Cancelar', () => {
    const e = tras(empezar, llega({ estado: 'pendiente' }), { tipo: 'pedir_cancelar' }, {
      tipo: 'cancelacion_fallida',
      cobro: cobro({ estado: 'pendiente' }),
      mensaje: 'No pudimos conectarnos. Revisa tu conexión y vuelve a intentar.',
    })
    expect(e.ocupado).toBeNull()
    expect(loQueSeVe(e).frases).toContain('No pudimos conectarnos. Revisa tu conexión y vuelve a intentar.')
    expect(acciones(e)).toEqual(['cancelar'])
  })

  it('si al cancelar resulta que ya estaba aprobado, manda el aprobado', () => {
    const e = tras(empezar, llega({ estado: 'pendiente' }), { tipo: 'pedir_cancelar' }, {
      tipo: 'cancelacion_fallida',
      cobro: cobro({ estado: 'aprobado' }),
      mensaje: 'No se puede cancelar',
    })
    expect(e.fase).toBe('aprobado')
    expect(loQueSeVe(e).frases).toEqual(['Emitiendo la boleta'])
  })

  it('no se pudo cancelar sin saber cómo quedó: el error, y se puede volver a intentar', () => {
    const e = tras(empezar, llega({ estado: 'pendiente' }), { tipo: 'pedir_cancelar' }, { tipo: 'no_se_pudo_cancelar', mensaje: 'Sin conexión' })
    expect(e.ocupado).toBeNull()
    expect(loQueSeVe(e).frases).toContain('Sin conexión')
  })

  it('Esc no cancela dos veces mientras la primera está en curso', () => {
    const e = tras(empezar, llega({ estado: 'pendiente' }), { tipo: 'pedir_cancelar' })
    expect(loQueSeVe(e).esc).toBeNull()
    expect(cobroEnMaquina(e, { tipo: 'pedir_cancelar' })).toBe(e)
  })
})

describe('cuando no se sabe si pagó (M1-RF5)', () => {
  const sinRespuesta = tras(empezar, llega({ estado: 'en_terminal' }), llega({ estado: 'sin_respuesta' }))

  it('pregunta "Mira la pantalla de la máquina: ¿salió aprobado?" con Sí y No, y Esc no decide', () => {
    const vista = loQueSeVe(sinRespuesta)
    expect(vista.titulo).toBe('Mira la pantalla de la máquina: ¿salió aprobado?')
    expect(vista.botones.map((b) => b.texto)).toEqual(['Sí', 'No'])
    expect(vista.esc).toBeNull()
  })

  it('NUNCA ofrece intentar de nuevo, cobrar de otra forma ni a mano mientras no se resuelva', () => {
    for (const e of [
      sinRespuesta,
      cobroEnMaquina(sinRespuesta, { tipo: 'dijo_que_si' }),
      cobroEnMaquina(sinRespuesta, { tipo: 'dijo_que_no' }),
      cobroEnMaquina(sinRespuesta, { tipo: 'sin_conexion' }),
    ]) {
      for (const accion of COBRAN_DE_NUEVO) expect(seOfrece(e, accion)).toBe(false)
    }
  })

  it('expirado también pregunta: la caja se cansó de esperar, pero el cliente pudo pagar igual', () => {
    const e = tras(empezar, llega({ estado: 'expirado' }))
    expect(e.fase).toBe('sin_respuesta')
    expect(acciones(e)).toEqual(['si', 'no'])
  })

  it('"Sí": se revisa con el proveedor y, si confirma, termina aprobado', () => {
    const revisando = cobroEnMaquina(sinRespuesta, { tipo: 'dijo_que_si' })
    expect(revisando.ocupado).toBe('revisando')
    expect(loQueSeVe(revisando).botones.map((b) => b.texto)).toEqual(['Revisando', 'No'])
    const e = cobroEnMaquina(revisando, { tipo: 'revisado', cobro: cobro({ estado: 'aprobado' }) })
    expect(e.fase).toBe('aprobado')
  })

  it('"Sí" pero el proveedor no lo confirma: "Todavía no lo vemos aprobado: espera unos segundos"', () => {
    const e = tras(
      empezar,
      llega({ estado: 'sin_respuesta' }),
      { tipo: 'dijo_que_si' },
      { tipo: 'revisado', cobro: cobro({ estado: 'sin_respuesta' }) },
    )
    expect(e.fase).toBe('sin_respuesta')
    expect(loQueSeVe(e).frases).toEqual(['Todavía no lo vemos aprobado: espera unos segundos.'])
    expect(acciones(e)).toEqual(['si', 'no'])
  })

  it('si revisar falla, se dice y se puede volver a contestar', () => {
    const e = tras(empezar, llega({ estado: 'sin_respuesta' }), { tipo: 'dijo_que_si' }, { tipo: 'no_se_pudo_revisar', mensaje: 'Sin conexión' })
    expect(e.ocupado).toBeNull()
    expect(loQueSeVe(e).frases).toContain('Sin conexión')
    expect(seOfrece(e, 'si')).toBe(true)
  })

  it('"No": se cancela, y recién cancelado ofrece reintentar o cobrar de otra forma', () => {
    const e = tras(empezar, llega({ estado: 'sin_respuesta' }), { tipo: 'dijo_que_no' }, { tipo: 'cancelacion', cobro: cobro({ estado: 'cancelado' }) })
    expect(e.fase).toBe('rechazado')
    expect(loQueSeVe(e).titulo).toBe('No se cobró')
    expect(seOfrece(e, 'intentar_de_nuevo')).toBe(true)
  })

  it('"No" con un expirado: la persona miró la máquina, así que no se cobró', () => {
    const e = tras(empezar, llega({ estado: 'expirado' }), { tipo: 'dijo_que_no' }, {
      tipo: 'cancelacion_fallida',
      cobro: cobro({ estado: 'expirado' }),
      mensaje: 'Un intento de cobro expirado no se puede cancelar',
    })
    expect(e.fase).toBe('rechazado')
    expect(loQueSeVe(e).titulo).toBe('No se cobró')
  })

  it('"No" pero ya estaba en la máquina: se cancela ahí y se sigue esperando, sin ofrecer cobrar', () => {
    const e = tras(empezar, llega({ estado: 'sin_respuesta' }), { tipo: 'dijo_que_no' }, { tipo: 'cancelar_en_la_maquina' })
    expect(e.fase).toBe('en_la_maquina')
    expect(hayQuePreguntar(e)).toBe(true)
    for (const accion of COBRAN_DE_NUEVO) expect(seOfrece(e, accion)).toBe(false)
  })

  it('Sí y No no se aceptan fuera de la pregunta', () => {
    const e = tras(empezar, llega({ estado: 'en_terminal' }))
    expect(cobroEnMaquina(e, { tipo: 'dijo_que_si' })).toBe(e)
    expect(cobroEnMaquina(e, { tipo: 'dijo_que_no' })).toBe(e)
  })
})

describe('después del rechazo', () => {
  const rechazado = tras(empezar, llega({ estado: 'rechazado', motivo: 'Tarjeta vencida' }))

  it('"Intentar de nuevo": un cobro nuevo sobre la misma venta, la misma máquina y el mismo monto', () => {
    const e = cobroEnMaquina(rechazado, { tipo: 'intentar_de_nuevo', intentoId: 'nuevo' })
    expect(e).toMatchObject({ fase: 'mandando', intentoId: 'nuevo', ventaId: VENTA, maquinaId: 'maquina-1', monto: 12990, enviando: true, cobro: null })
  })

  it('"Cobrar de otra forma": mientras vuelve a la cuenta nada más se puede apretar, y después se cierra', () => {
    const volviendo = cobroEnMaquina(rechazado, { tipo: 'volviendo' })
    expect(loQueSeVe(volviendo).botones.every((b) => b.deshabilitado)).toBe(true)
    expect(loQueSeVe(volviendo).esc).toBeNull()
    expect(cobroEnMaquina(volviendo, { tipo: 'cerrar' })).toEqual(PANTALLA_CERRADA)
  })

  it('Esc es cobrar de otra forma: sale sin cobrar nada', () => {
    expect(loQueSeVe(rechazado).esc).toBe('otra_forma')
  })

  it('ofrece cobrar con la máquina a mano, por si lo que falló fue la máquina', () => {
    expect(loQueSeVe(rechazado).botones.find((b) => b.accion === 'a_mano')).toMatchObject({
      texto: 'Cobrar con la máquina a mano',
      tipo: 'enlace',
    })
  })

  it('no se reintenta desde un cobro que sigue vivo', () => {
    const vivo = tras(empezar, llega({ estado: 'en_terminal' }))
    expect(cobroEnMaquina(vivo, { tipo: 'intentar_de_nuevo', intentoId: 'nuevo' })).toBe(vivo)
  })
})

describe('cuando el cobro no llega a la máquina (M1-RF6)', () => {
  it('la máquina no contesta: lo dice y ofrece cobrar con la máquina a mano primero', () => {
    const e = tras(empezar, { tipo: 'no_se_pudo_mandar', mensaje: null, maquinaNoContesta: true, maquinaOcupada: false })
    const vista = loQueSeVe(e)
    expect(vista.titulo).toBe('La máquina no contesta')
    expect(vista.botones.map((b) => [b.accion, b.tipo])).toEqual([
      ['a_mano', 'principal'],
      ['intentar_de_nuevo', 'secundario'],
      ['otra_forma', 'enlace'],
    ])
  })

  it('el servidor no lo aceptó: su mensaje, tal cual', () => {
    const e = tras(empezar, { tipo: 'no_se_pudo_mandar', mensaje: "La terminal 'Caja 1' está dada de baja", maquinaNoContesta: false, maquinaOcupada: false })
    expect(loQueSeVe(e)).toMatchObject({
      titulo: 'No pudimos mandar el cobro a la máquina',
      frases: ["La terminal 'Caja 1' está dada de baja"],
    })
  })

  it('SE CORTÓ LA RED AL MANDAR: no ofrece cobrar a mano hasta saber si el cobro quedó creado', () => {
    const e = tras(empezar, { tipo: 'pedido_sin_confirmar', mensaje: null, maquinaNoContesta: false })
    expect(e.fase).toBe('mandando')
    expect(hayQuePreguntar(e)).toBe(true)
    for (const accion of COBRAN_DE_NUEVO) expect(seOfrece(e, accion)).toBe(false)
    // Si la consulta encuentra el cobro, se sigue como cualquier otro.
    expect(cobroEnMaquina(e, llega({ estado: 'en_terminal' })).fase).toBe('en_la_maquina')
  })

  it('si la consulta confirma que no existe, recién ahí ofrece las salidas, con el motivo que se guardó', () => {
    const e = tras(empezar, { tipo: 'pedido_sin_confirmar', mensaje: 'Datos inválidos', maquinaNoContesta: false }, { tipo: 'no_existe' })
    expect(e.fase).toBe('no_se_pudo')
    expect(loQueSeVe(e).frases).toEqual(['Datos inválidos'])
    expect(seOfrece(e, 'a_mano')).toBe(true)
  })

  it('un cobro que ya se había visto y desaparece: antes de cobrar de nuevo, mirar la máquina', () => {
    const e = tras(empezar, llega({ estado: 'en_terminal' }), { tipo: 'no_existe' })
    expect(loQueSeVe(e).frases).toEqual(['No encontramos ese cobro en el sistema. Mira la máquina antes de cobrar de nuevo.'])
  })

  it('409 YA_HAY_UN_COBRO_EN_CURSO con el id: se sigue ese cobro, no se manda otro', () => {
    const e = tras(empezar, { tipo: 'hay_otro_cobro_vivo', intentoId: 'el-vivo' })
    expect(e).toMatchObject({ fase: 'mandando', intentoId: 'el-vivo', confirmado: false })
    expect(hayQuePreguntar(e)).toBe(true)
    expect(cobroEnMaquina(e, { tipo: 'respuesta', cobro: cobro({ id: 'el-vivo', estado: 'en_terminal' }) }).fase).toBe('en_la_maquina')
  })

  it('409 YA_HAY_UN_COBRO_EN_CURSO sin poder ubicarlo: solo "Intentar de nuevo", que el servidor vuelve a frenar si sigue vivo', () => {
    const e = tras(empezar, { tipo: 'otro_cobro_vivo_sin_ubicar', mensaje: 'Esta venta ya tiene un cobro en curso' })
    const vista = loQueSeVe(e)
    expect(vista.titulo).toBe('Esta venta ya tiene un cobro en curso')
    expect(acciones(e)).toEqual(['intentar_de_nuevo'])
    expect(vista.esc).toBeNull()
  })
})

/**
 * LO QUE DEJÓ LA PRUEBA CON UNA POINT DE VERDAD (29 y 30-09-2026).
 *
 * La orden anterior quedó encolada en el aparato y Mercado Pago rebotó toda la
 * noche con 409 `already_queued_order_for_terminal`. La pantalla decía
 * "Rechazado", que es mentira: nadie pasó una tarjeta.
 */
describe('la máquina quedó con un cobro pendiente', () => {
  const MOTIVO_DE_HOY =
    'No se pudo mandar a la terminal: La máquina ya tiene un cobro pendiente: cancélalo o espera a que expire'

  it('NO dice "Rechazado": dice que la máquina tiene un cobro pendiente y que se cancela ahí', () => {
    const e = tras(empezar, llega({ estado: 'rechazado', motivo: MOTIVO_DE_HOY }))
    const vista = loQueSeVe(e)
    expect(vista.titulo).toBe('La máquina todavía tiene un cobro pendiente')
    expect(vista.frases).toEqual([
      'Nadie rechazó la tarjeta: la máquina quedó con un cobro anterior esperando.',
      'Cancélalo en la máquina (aprieta Cancelar o la tecla roja) y vuelve a intentar.',
    ])
  })

  it('ofrece intentar de nuevo primero (cancelada la anterior, el cobro sale), cobrar de otra forma y a mano', () => {
    const e = tras(empezar, llega({ estado: 'rechazado', motivo: MOTIVO_DE_HOY }))
    expect(loQueSeVe(e).botones.map((b) => [b.accion, b.tipo])).toEqual([
      ['intentar_de_nuevo', 'principal'],
      ['otra_forma', 'secundario'],
      ['a_mano', 'enlace'],
    ])
    expect(loQueSeVe(e).esc).toBe('otra_forma')
  })

  it('con la frase nueva del servidor también: "tiene un cobro pendiente en su pantalla"', () => {
    const e = tras(
      empezar,
      llega({
        estado: 'rechazado',
        motivo: 'La máquina tiene un cobro pendiente en su pantalla. Cancélalo ahí y vuelve a intentar.',
      }),
    )
    expect(loQueSeVe(e).titulo).toBe('La máquina todavía tiene un cobro pendiente')
  })

  it('con el código propio del backend alcanza, aunque el motivo venga en cualquier palabra', () => {
    const e = tras(
      empezar,
      llega({ estado: 'rechazado', codigo: 'MAQUINA_CON_COBRO_PENDIENTE', motivo: 'Mercado Pago no aceptó el cobro' }),
    )
    expect(loQueSeVe(e).titulo).toBe('La máquina todavía tiene un cobro pendiente')
  })

  it('también cuando el pedido falla y el cobro nunca existió', () => {
    const e = tras(empezar, {
      tipo: 'no_se_pudo_mandar',
      mensaje: 'La máquina ya tiene un cobro pendiente',
      maquinaNoContesta: false,
      maquinaOcupada: true,
    })
    expect(loQueSeVe(e).titulo).toBe('La máquina todavía tiene un cobro pendiente')
  })

  it('un rechazo de verdad sigue diciendo "Rechazado": no se disfraza de máquina ocupada', () => {
    const e = tras(empezar, llega({ estado: 'rechazado', motivo: 'Fondos insuficientes' }))
    expect(loQueSeVe(e).titulo).toBe('Rechazado')
    expect(loQueSeVe(e).frases).toEqual(['Fondos insuficientes'])
  })

  it('el cobro que sigue arranca limpio: intentar de nuevo se olvida de la máquina ocupada', () => {
    const e = tras(empezar, llega({ estado: 'rechazado', motivo: MOTIVO_DE_HOY }), {
      tipo: 'intentar_de_nuevo',
      intentoId: 'otro',
    })
    expect(e.maquinaOcupada).toBe(false)
    expect(loQueSeVe(e).titulo).toBe('Mandando a la máquina')
  })
})

describe('esMaquinaConCobroPendiente', () => {
  it('reconoce el código, con el nombre que el backend le ponga', () => {
    for (const codigo of ['MAQUINA_CON_COBRO_PENDIENTE', 'POS_ORDEN_ENCOLADA', 'MAQUINA_OCUPADA', 'ALREADY_QUEUED_ORDER'])
      expect(esMaquinaConCobroPendiente(codigo, null)).toBe(true)
  })

  it('y las palabras del motivo mientras el código no llegue', () => {
    expect(esMaquinaConCobroPendiente(null, 'La máquina ya tiene un cobro pendiente: cancélalo')).toBe(true)
    expect(esMaquinaConCobroPendiente(null, 'already_queued_order_for_terminal')).toBe(true)
  })

  /**
   * LAS FRASES DE VERDAD DEL SERVIDOR, palabra por palabra. El cobro rebotado no
   * llega con código: llega con el motivo escrito, y el servidor ya lo escribió
   * de dos maneras. Si la pantalla exige una frase exacta, vuelve a decir
   * "Rechazado" con la otra, que es justo lo que se está arreglando.
   */
  it('las dos frases que manda el servidor, tal como las manda', () => {
    expect(
      esMaquinaConCobroPendiente(null, 'La máquina ya tiene un cobro pendiente. Cancélalo en la máquina o espera a que venza.'),
    ).toBe(true)
    expect(
      esMaquinaConCobroPendiente(null, 'La máquina tiene un cobro pendiente en su pantalla. Cancélalo ahí y vuelve a intentar.'),
    ).toBe(true)
  })

  it('y el nombre que el servidor le puso al código', () => {
    expect(esMaquinaConCobroPendiente('MAQUINA_CON_COBRO_ENCOLADO', null)).toBe(true)
  })

  it('no confunde otro rechazo ni el cobro vivo de ESTA venta, que se atiende aparte', () => {
    expect(esMaquinaConCobroPendiente(null, null)).toBe(false)
    expect(esMaquinaConCobroPendiente(null, 'Fondos insuficientes')).toBe(false)
    expect(esMaquinaConCobroPendiente('YA_HAY_UN_COBRO_EN_CURSO', 'Esta venta ya tiene un cobro en curso')).toBe(false)
  })
})

describe('aprobado que tarda en emitirse', () => {
  const aprobado = tras(empezar, llega({ estado: 'aprobado' }))

  it('la venta que sale después se marca emitida', () => {
    expect(loQueSeVe(cobroEnMaquina(aprobado, { tipo: 'venta_emitida' })).frases).toEqual(['Boleta emitida'])
  })

  it('si no sale, deja seguir vendiendo y nunca ofrece volver a cobrar', () => {
    const e = cobroEnMaquina(aprobado, { tipo: 'boleta_demorada' })
    const vista = loQueSeVe(e)
    expect(vista.frases).toEqual([
      'El pago entró, pero el documento todavía no sale.',
      'No vuelvas a cobrar: la venta queda avisada para revisarla.',
    ])
    expect(acciones(e)).toEqual(['seguir_vendiendo'])
    // Se sigue preguntando: si sale, termina bien.
    expect(hayQuePreguntar(e)).toBe(true)
  })

  it('la demora no se marca sobre una venta ya emitida', () => {
    const emitida = cobroEnMaquina(aprobado, { tipo: 'venta_emitida' })
    expect(cobroEnMaquina(emitida, { tipo: 'boleta_demorada' })).toBe(emitida)
  })

  it('el comprobante interno se registra, no se emite', () => {
    const e = tras({ ...empezar, documento: 'ticket' }, llega({ estado: 'aprobado', venta: { id: VENTA, estado: 'borrador', tipoDocumento: 'ticket', folio: null } }))
    expect(loQueSeVe(e).frases).toEqual(['Registrando el comprobante interno'])
  })
})

describe('recargar a mitad del cobro (M1-CA3)', () => {
  const retomar = (c: CobroEnMaquina | null): Evento => ({
    tipo: 'retomar',
    intentoId: INTENTO,
    ventaId: VENTA,
    maquinaId: 'maquina-1',
    maquina: 'Caja 1',
    monto: 12990,
    cobro: c,
  })

  it('retoma el mismo cobro, en el momento en que está', () => {
    const e = tras(retomar(cobro({ estado: 'en_terminal' })))
    expect(e).toMatchObject({ fase: 'en_la_maquina', intentoId: INTENTO, ventaId: VENTA, confirmado: true })
  })

  it('sin respuesta del servidor retoma igual, esperando, y no lo da por perdido', () => {
    const e = tras(retomar(null))
    expect(e.fase).toBe('mandando')
    expect(loQueSeVe(e).aviso).toBe('Sin conexión con el sistema: seguimos intentando.')
    expect(hayQuePreguntar(e)).toBe(true)
  })

  it('si al recargar ya estaba aprobado y emitido, termina solo', () => {
    const e = tras(retomar(cobro({ estado: 'aprobado', venta: { id: VENTA, estado: 'emitida', tipoDocumento: 'boleta', folio: 5 } })))
    expect(e.fase).toBe('aprobado')
    expect(e.ventaEmitida).toBe(true)
  })

  it('no pisa un cobro que ya se empezó', () => {
    const e = tras(empezar)
    expect(cobroEnMaquina(e, retomar(cobro({ estado: 'rechazado' })))).toBe(e)
  })
})

describe('lo que dice la pantalla', () => {
  it('sin guiones ni rayas en ningún texto, en ningún momento', () => {
    const momentos: EstadoDeLaPantalla[] = [
      tras(empezar),
      tras(empezar, llega({ estado: 'en_terminal' }), { tipo: 'ver_como_cancelar' }),
      tras(empezar, llega({ estado: 'pendiente' }), { tipo: 'pedir_cancelar' }, { tipo: 'cancelar_en_la_maquina' }),
      tras(empezar, llega({ estado: 'sin_respuesta' }), { tipo: 'dijo_que_si' }, { tipo: 'revisado', cobro: cobro({ estado: 'sin_respuesta' }) }),
      tras(empezar, llega({ estado: 'aprobado', tarjeta: { marca: 'visa', ultimos4: '4242', tipo: 'credito' }, autorizacion: '0001' })),
      tras(empezar, llega({ estado: 'aprobado', tarjeta: { marca: 'cash', ultimos4: null, tipo: null } })),
      tras(empezar, llega({ estado: 'aprobado' }), { tipo: 'boleta_demorada' }),
      tras(empezar, llega({ estado: 'rechazado' })),
      tras(empezar, { tipo: 'no_se_pudo_mandar', mensaje: null, maquinaNoContesta: true, maquinaOcupada: false }),
      tras(empezar, { tipo: 'otro_cobro_vivo_sin_ubicar', mensaje: null }),
      tras(empezar, llega({ estado: 'pendiente' }), { tipo: 'pedir_cancelar' }, { tipo: 'cancelacion', cobro: cobro({ estado: 'cancelado' }) }),
      tras(empezar, { tipo: 'sin_conexion' }),
    ]
    for (const e of momentos) {
      const vista = loQueSeVe(e)
      const textos = [vista.titulo, ...vista.frases, vista.pago ?? '', vista.aviso ?? '', ...vista.botones.map((b) => b.texto)]
      for (const texto of textos) expect(texto).not.toMatch(/[-–—]/)
    }
  })

  it('cerrada no dice nada', () => {
    expect(loQueSeVe(PANTALLA_CERRADA)).toMatchObject({ titulo: '', botones: [], esc: null })
  })

  it('lo que no se ofrece no se hace, aunque llegue por teclado', () => {
    const e = tras(empezar, llega({ estado: 'en_terminal' }))
    expect(seOfrece(e, 'cancelar')).toBe(false)
    expect(seOfrece(e, 'como_cancelo')).toBe(true)
    expect(seOfrece(PANTALLA_CERRADA, 'listo')).toBe(false)
  })
})

describe('el papel dice con qué tarjeta se pagó (M1-RF9)', () => {
  it('con todo lo que entrega el proveedor', () => {
    expect(textoDelPago({ tarjeta: { marca: 'Visa', ultimos4: '4242', tipo: 'debito' }, autorizacion: '123456' })).toBe(
      'Débito · Visa terminada en 4242 · Autorización 123456',
    )
  })

  it('lo que no viene no va', () => {
    expect(textoDelPago({ tarjeta: null, autorizacion: null })).toBe('Tarjeta')
    expect(textoDelPago({ tarjeta: { marca: null, ultimos4: '4242', tipo: 'credito' }, autorizacion: null })).toBe('Crédito · terminada en 4242')
    expect(textoDelPago({ tarjeta: { marca: 'Mastercard', ultimos4: null, tipo: null }, autorizacion: 'A1B2' })).toBe(
      'Tarjeta · Mastercard · Autorización A1B2',
    )
  })

  it('la marca en minúscula se lee con mayúscula, y de la tarjeta enmascarada quedan los cuatro últimos', () => {
    expect(textoDelPago({ tarjeta: { marca: 'visa', ultimos4: '************4242', tipo: 'debito' }, autorizacion: null })).toBe(
      'Débito · Visa terminada en 4242',
    )
  })
})

/**
 * LA PRIMERA VENTA CON UNA POINT DE VERDAD (29-09-2026) SE PAGÓ EN EFECTIVO.
 *
 * La máquina siempre le ofrece al cliente elegir entre tarjeta y efectivo, y no
 * hay forma de impedirlo por API. Mercado Pago informó `cash` y sin tipo de
 * tarjeta; la pantalla decía "Tarjeta · Cash" y los $2.000 del cajón quedaron
 * anotados en la cuenta de tarjetas.
 */
describe('cuando el cliente paga en efectivo en la máquina', () => {
  const EN_EFECTIVO = { marca: 'cash', ultimos4: null, tipo: null } as const
  const AVISO = 'El cliente eligió efectivo en la máquina: recibe la plata y guárdala en el cajón.'

  it('el papel y la pantalla dicen "Efectivo", no "Tarjeta"', () => {
    expect(textoDelPago({ tarjeta: EN_EFECTIVO, autorizacion: null })).toBe('Efectivo')
    expect(textoDelPago({ tarjeta: EN_EFECTIVO, autorizacion: '123456' })).toBe('Efectivo · Autorización 123456')
  })

  it('el día que el backend mande el medio, también', () => {
    expect(textoDelPago({ tarjeta: { marca: null, ultimos4: null, tipo: 'efectivo' }, autorizacion: null })).toBe('Efectivo')
  })

  it('la pantalla del cobro avisa que hay plata que recibir, antes que nada', () => {
    const e = tras(
      empezar,
      llega({
        estado: 'aprobado',
        tarjeta: EN_EFECTIVO,
        venta: { id: VENTA, estado: 'emitida', tipoDocumento: 'boleta', folio: 90063 },
      }),
    )
    const vista = loQueSeVe(e)
    expect(vista.frases).toEqual([AVISO, 'Boleta emitida'])
    expect(vista.pago).toBe('Efectivo')
  })

  it('y también mientras la boleta se está emitiendo, o si se demora', () => {
    const emitiendo = tras(empezar, llega({ estado: 'aprobado', tarjeta: EN_EFECTIVO }))
    expect(loQueSeVe(emitiendo).frases).toEqual([AVISO, 'Emitiendo la boleta'])
    expect(loQueSeVe(cobroEnMaquina(emitiendo, { tipo: 'boleta_demorada' })).frases[0]).toBe(AVISO)
  })

  it('el aviso de cobrado del mostrador lo dice: es lo que queda cuando la pantalla se cierra sola', () => {
    expect(avisoConElMedioReal('Boleta emitida · $2.000', { tarjeta: EN_EFECTIVO })).toBe(
      'Boleta emitida · $2.000 · Pagado en efectivo en la máquina: la plata va al cajón',
    )
  })

  it('un pago con tarjeta no cambia en nada', () => {
    const conTarjeta = { tarjeta: { marca: 'Visa', ultimos4: '4242', tipo: 'debito' } } as const
    expect(avisoConElMedioReal('Boleta emitida · $2.000', conTarjeta)).toBe('Boleta emitida · $2.000')
    const e = tras(
      empezar,
      llega({ estado: 'aprobado', tarjeta: conTarjeta.tarjeta, venta: { id: VENTA, estado: 'emitida', tipoDocumento: 'boleta', folio: 1 } }),
    )
    expect(loQueSeVe(e).frases).toEqual(['Boleta emitida'])
  })
})

describe('medioRealDelCobro', () => {
  it('manda el tipo que informó la máquina', () => {
    expect(medioRealDelCobro({ tarjeta: { marca: 'Visa', ultimos4: '4242', tipo: 'credito' } })).toBe('credito')
    expect(medioRealDelCobro({ tarjeta: { marca: null, ultimos4: null, tipo: 'efectivo' } })).toBe('efectivo')
  })

  it('sin tipo, la marca delata el efectivo, como lo manda Mercado Pago hoy', () => {
    for (const marca of ['cash', 'CASH', ' efectivo ', 'Dinero en efectivo'])
      expect(medioRealDelCobro({ tarjeta: { marca, ultimos4: null, tipo: null } })).toBe('efectivo')
  })

  it('lo que la máquina no dijo no se inventa', () => {
    expect(medioRealDelCobro({ tarjeta: null })).toBeNull()
    expect(medioRealDelCobro({ tarjeta: { marca: 'Mastercard', ultimos4: null, tipo: null } })).toBeNull()
  })

  /**
   * LA PLATA DE LA CUENTA NO ES PLATA DEL CAJÓN.
   *
   * Mercado Pago llama `account_money` al saldo de la billetera del cliente: ese
   * pago entra a la cuenta, no al cajón. Si la pantalla lo confundiera con
   * efectivo, el cajero recibiría plata por algo que el cliente ya pagó, o sea
   * se le cobraría dos veces. Ante la duda, no se inventa efectivo.
   */
  it('la plata de la cuenta de Mercado Pago NO es efectivo', () => {
    for (const marca of ['account_money', 'Dinero en cuenta', 'digital_wallet', 'money'])
      expect(medioRealDelCobro({ tarjeta: { marca, ultimos4: null, tipo: null } })).toBeNull()
  })
})

describe('el id del cobro es un uuid', () => {
  const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

  it('usa randomUUID cuando el navegador lo tiene', () => {
    expect(nuevoIdDeCobro({ randomUUID: () => 'desde-el-navegador', getRandomValues: (a) => a })).toBe('desde-el-navegador')
  })

  it('sin randomUUID (una tablet que entra por la IP del local) arma un uuid v4 igual', () => {
    const id = nuevoIdDeCobro({ getRandomValues: <T extends ArrayBufferView | null>(a: T) => {
      const bytes = a as unknown as Uint8Array
      for (let i = 0; i < bytes.length; i++) bytes[i] = (i * 37 + 11) % 256
      return a
    } })
    expect(id).toMatch(UUID_V4)
  })

  it('dos cobros no comparten id', () => {
    expect(nuevoIdDeCobro()).not.toBe(nuevoIdDeCobro())
  })
})

describe('la máquina que no contesta, por el código del servidor', () => {
  it('reconoce los códigos que hablan de la máquina sin señal', () => {
    expect(esMaquinaQueNoContesta('MAQUINA_NO_CONTESTA')).toBe(true)
    expect(esMaquinaQueNoContesta('TERMINAL_DESCONECTADA')).toBe(true)
    expect(esMaquinaQueNoContesta('TERMINAL_POS_INACTIVA')).toBe(false)
    expect(esMaquinaQueNoContesta(null)).toBe(false)
  })
})
