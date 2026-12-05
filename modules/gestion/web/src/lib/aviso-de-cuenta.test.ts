import { describe, expect, it } from 'vitest'
import type { MiPlan } from '../api/plan'
import { NEGOCIO_EN_PAUSA, NEGOCIO_SIN_PLAN_VIGENTE, NEGOCIO_SUSPENDIDO } from '../api/bloqueo-del-plan'
import {
  accionDelBloqueo,
  avisoDeCuenta,
  cerradoHoy,
  marcaDeCierre,
  PIDELE_AL_DUENO,
  RUTA_DE_LOS_PLANES,
  tipoDeAviso,
} from './aviso-de-cuenta'

/** 15-09-2026 al mediodía, hora local. */
const AHORA = new Date(2026, 8, 15, 12, 0)

/** Un negocio en prueba, al día. Cada test cambia lo que prueba. */
function unPlan(cambios: Partial<MiPlan> = {}): MiPlan {
  return {
    plan: 'inicio',
    estado: 'trial',
    pruebaHasta: '2026-09-20',
    pagadoHasta: null,
    graciaHasta: '2026-09-23',
    diasRestantes: 5,
    puedeOperar: true,
    aviso: null,
    precios: { inicio: 39990 },
    pasarela: 'apagada',
    suscripcion: null,
    ...cambios,
  }
}

const admin = { esAdmin: true, ahora: AHORA }
const cajero = { esAdmin: false, ahora: AHORA }

describe('lo pagado: 30 días de gracia y pausa desde el 15 (02-11-2026)', () => {
  const vencido = (cambios: Partial<MiPlan>) =>
    unPlan({
      estado: 'activo',
      pruebaHasta: null,
      pagadoHasta: '2026-09-10',
      graciaHasta: '2026-10-10',
      pausaDesde: '2026-09-25',
      diasRestantes: -5,
      ...cambios,
    })

  it('EN GRACIA, lo pagado dice desde cuándo solo se vende', () => {
    expect(avisoDeCuenta(vencido({ aviso: 'en_gracia' }), admin)?.texto).toBe(
      'Tu plan venció el 10-09-2026. Tienes hasta el 10-10-2026 para renovarlo. Desde el 25-09-2026 solo vas a poder vender, emitir y cobrar.',
    )
  })

  it('EN PAUSA: rojo, no se cierra, dice que sigue vendiendo y hasta cuándo salen las boletas', () => {
    expect(avisoDeCuenta(vencido({ aviso: 'en_pausa', soloVender: true }), admin)).toMatchObject({
      tipo: 'en_pausa',
      tono: 'rojo',
      cerrable: false,
      texto:
        'Tu plan está pendiente de pago: puedes vender, emitir y cobrar, pero lo demás espera a que lo renueves. Tus boletas siguen saliendo hasta el 10-10-2026.',
      accion: { texto: 'Renovar plan', a: RUTA_DE_LOS_PLANES },
    })
  })

  it('un 402 de pausa NO dice "modo consulta": el negocio sigue vendiendo', () => {
    expect(tipoDeAviso(vencido({ aviso: 'en_gracia' }), NEGOCIO_EN_PAUSA)).toBe('en_pausa')
    expect(tipoDeAviso(null, NEGOCIO_EN_PAUSA)).toBe('en_pausa')
    expect(accionDelBloqueo(NEGOCIO_EN_PAUSA, true)?.texto).toBe('Renovar plan')
  })

  it('si ya pasó a modo consulta, manda eso aunque haya llegado un 402 de pausa', () => {
    expect(tipoDeAviso(vencido({ estado: 'solo_lectura', puedeOperar: false, aviso: 'vencido' }), NEGOCIO_EN_PAUSA)).toBe(
      'vencido',
    )
  })

  it('la prueba no se pausa: su aviso en gracia es el de siempre', () => {
    expect(avisoDeCuenta(unPlan({ aviso: 'en_gracia', pruebaHasta: '2026-09-14' }), admin)?.texto).toMatch(
      /después vas a poder mirar, pero no vender\.$/,
    )
  })
})

describe('el aviso de arriba', () => {
  it('POR VENCER: ámbar, se cierra por el día, y lleva a ver los planes', () => {
    const aviso = avisoDeCuenta(unPlan({ aviso: 'por_vencer' }), admin)
    expect(aviso).toMatchObject({
      tipo: 'por_vencer',
      tono: 'ambar',
      cerrable: true,
      texto: 'Te quedan 5 días de prueba. Activa tu plan para seguir vendiendo después del 20-09-2026.',
      accion: { texto: 'Ver mi plan', a: RUTA_DE_LOS_PLANES, correo: false },
      paraElQueNoEsAdmin: null,
    })
  })

  it('por vencer habla en singular con un día, y dice "hoy" el último', () => {
    expect(avisoDeCuenta(unPlan({ aviso: 'por_vencer', diasRestantes: 1 }), admin)?.texto).toBe(
      'Te queda 1 día de prueba. Activa tu plan para seguir vendiendo después del 20-09-2026.',
    )
    expect(avisoDeCuenta(unPlan({ aviso: 'por_vencer', diasRestantes: 0 }), admin)?.texto).toBe(
      'Hoy termina tu prueba. Activa tu plan para seguir vendiendo mañana.',
    )
  })

  it('si el backend no manda los días, los cuenta desde la fecha', () => {
    const aviso = avisoDeCuenta(unPlan({ aviso: 'por_vencer', diasRestantes: null, pruebaHasta: '2026-09-18' }), admin)
    expect(aviso?.texto).toBe('Te quedan 3 días de prueba. Activa tu plan para seguir vendiendo después del 18-09-2026.')
  })

  it('un plan PAGADO a mano que se acaba no habla de prueba', () => {
    const aviso = avisoDeCuenta(
      unPlan({ estado: 'activo', pruebaHasta: '2026-07-01', pagadoHasta: '2026-09-18', diasRestantes: 3, aviso: 'por_vencer' }),
      admin,
    )
    expect(aviso?.texto).toBe(
      'Te quedan 3 días de plan pagado. Renueva tu plan para seguir vendiendo después del 18-09-2026.',
    )
  })

  it('EN GRACIA: rojo, no se cierra, y dice hasta cuándo puede vender', () => {
    const aviso = avisoDeCuenta(
      unPlan({ aviso: 'en_gracia', pruebaHasta: '2026-09-12', graciaHasta: '2026-09-15', diasRestantes: 0 }),
      admin,
    )
    expect(aviso).toMatchObject({
      tipo: 'en_gracia',
      tono: 'rojo',
      cerrable: false,
      texto:
        'Tu prueba terminó el 12-09-2026. Tienes hasta el 15-09-2026 para activar tu plan; después vas a poder mirar, pero no vender.',
      accion: { texto: 'Activar plan', a: RUTA_DE_LOS_PLANES },
    })
  })

  it('VENCIDO: rojo fijo, modo consulta, con el botón para activar el plan', () => {
    const aviso = avisoDeCuenta(unPlan({ estado: 'solo_lectura', puedeOperar: false, aviso: 'vencido' }), admin)
    expect(aviso).toMatchObject({
      tipo: 'vencido',
      tono: 'rojo',
      cerrable: false,
      texto:
        'Tu negocio quedó en modo consulta: puedes mirar y bajar todo, pero para vender tienes que activar un plan.',
      accion: { texto: 'Activar plan', a: RUTA_DE_LOS_PLANES },
    })
  })

  it('si no puede operar, avisa que no vende aunque el backend no mande aviso', () => {
    expect(tipoDeAviso(unPlan({ puedeOperar: false, aviso: null }))).toBe('vencido')
    expect(tipoDeAviso(unPlan({ puedeOperar: false, aviso: 'cobro_fallido' }))).toBe('vencido')
  })

  it('SUSPENDIDO: rojo fijo, y el botón es el correo armado, no activar un plan', () => {
    const aviso = avisoDeCuenta(unPlan({ estado: 'suspendido', puedeOperar: false, aviso: 'suspendido' }), {
      ...admin,
      negocio: 'Almacén Rosa',
      subdominio: 'almacenrosa',
    })
    expect(aviso).toMatchObject({ tipo: 'suspendido', tono: 'rojo', cerrable: false })
    expect(aviso?.texto).toBe('Tu negocio está suspendido: puedes mirar y bajar todo, pero no vender.')
    expect(aviso?.accion?.correo).toBe(true)
    expect(aviso?.accion?.a.startsWith('mailto:contacto@higestio.com?subject=')).toBe(true)
    expect(decodeURIComponent(aviso?.accion?.a ?? '')).toContain('almacenrosa.higestio.com')
  })

  it('COBRO FALLIDO con el plan todavía pagado: ámbar, y lleva a actualizar la tarjeta', () => {
    const aviso = avisoDeCuenta(
      unPlan({
        estado: 'activo',
        pagadoHasta: '2026-09-30',
        graciaHasta: '2026-10-03',
        aviso: 'cobro_fallido',
        suscripcion: { estado: 'con_problemas', tarjeta: { marca: 'Visa', ultimos4: '4242' }, proximoCobro: null },
      }),
      admin,
    )
    expect(aviso).toMatchObject({
      tipo: 'cobro_fallido',
      tono: 'ambar',
      cerrable: true,
      texto: 'No pudimos cobrar tu tarjeta. El plan sigue activo hasta el 30-09-2026.',
      accion: { texto: 'Actualizar tarjeta', a: RUTA_DE_LOS_PLANES },
    })
  })

  it('cobro fallido durante la prueba habla de la prueba, y pasa a rojo cuando la prueba ya terminó', () => {
    const conPrueba = avisoDeCuenta(
      unPlan({ aviso: 'cobro_fallido', suscripcion: { estado: 'con_problemas', tarjeta: null, proximoCobro: null } }),
      admin,
    )
    expect(conPrueba).toMatchObject({
      tono: 'ambar',
      texto: 'No pudimos cobrar tu tarjeta. La prueba sigue hasta el 20-09-2026.',
    })
    const pruebaTerminada = avisoDeCuenta(
      unPlan({ aviso: 'cobro_fallido', pruebaHasta: '2026-09-14', graciaHasta: '2026-09-17', diasRestantes: -1 }),
      admin,
    )
    expect(pruebaTerminada).toMatchObject({ tono: 'rojo', cerrable: false })
  })

  it('cobro fallido con lo pagado ya vencido pasa a rojo y no se cierra', () => {
    const aviso = avisoDeCuenta(
      unPlan({ estado: 'activo', pagadoHasta: '2026-09-13', graciaHasta: '2026-09-16', aviso: 'cobro_fallido' }),
      admin,
    )
    expect(aviso).toMatchObject({ tono: 'rojo', cerrable: false })
    expect(aviso?.texto).toBe(
      'No pudimos cobrar tu tarjeta. Hay tiempo hasta el 16-09-2026 para actualizarla; después vas a poder mirar, pero no vender.',
    )
  })

  it('AL QUE NO ES ADMINISTRADOR, sin botón: que le pida al dueño', () => {
    for (const cambios of [
      { aviso: 'por_vencer' as const },
      { aviso: 'en_gracia' as const },
      { estado: 'solo_lectura' as const, puedeOperar: false, aviso: 'vencido' as const },
    ]) {
      const aviso = avisoDeCuenta(unPlan(cambios), cajero)
      expect(aviso?.accion).toBeNull()
      expect(aviso?.paraElQueNoEsAdmin).toBe(PIDELE_AL_DUENO)
    }
    const cobro = avisoDeCuenta(unPlan({ estado: 'activo', pagadoHasta: '2026-09-30', aviso: 'cobro_fallido' }), cajero)
    expect(cobro?.accion).toBeNull()
    expect(cobro?.texto).toBe('No pudimos cobrar la tarjeta con que se paga el plan. El plan sigue activo hasta el 30-09-2026.')
    expect(cobro?.paraElQueNoEsAdmin).toBe('Pídele al dueño que la actualice.')
    expect(avisoDeCuenta(unPlan({ estado: 'suspendido', puedeOperar: false }), cajero)).toMatchObject({
      accion: null,
      paraElQueNoEsAdmin: 'Pídele al dueño que nos escriba.',
    })
  })

  it('DON CLAUDIO: activo y sin fecha de pago, nunca ve nada', () => {
    const donClaudio = unPlan({
      plan: 'inicio',
      estado: 'activo',
      pruebaHasta: '2026-08-01',
      pagadoHasta: null,
      graciaHasta: null,
      diasRestantes: null,
      puedeOperar: true,
      aviso: null,
    })
    expect(tipoDeAviso(donClaudio)).toBeNull()
    expect(avisoDeCuenta(donClaudio, admin)).toBeNull()
    expect(avisoDeCuenta(donClaudio, cajero)).toBeNull()
  })

  it('mientras el plan no se leyó no avisa nada, salvo que haya llegado un rechazo', () => {
    expect(avisoDeCuenta(null, admin)).toBeNull()
    expect(avisoDeCuenta(null, { ...admin, bloqueo: NEGOCIO_SIN_PLAN_VIGENTE })?.tipo).toBe('vencido')
    expect(avisoDeCuenta(null, { ...admin, bloqueo: NEGOCIO_SUSPENDIDO })?.tipo).toBe('suspendido')
  })

  it('un rechazo recién llegado manda sobre un plan leído antes del corte', () => {
    const leidoAntes = unPlan({ aviso: 'por_vencer' })
    expect(avisoDeCuenta(leidoAntes, { ...admin, bloqueo: NEGOCIO_SIN_PLAN_VIGENTE })).toMatchObject({
      tipo: 'vencido',
      tono: 'rojo',
    })
  })
})

describe('el aviso que sale cuando algo se rechaza por el plan', () => {
  it('al administrador lo lleva a la pestaña Plan', () => {
    expect(accionDelBloqueo(NEGOCIO_SIN_PLAN_VIGENTE, true)).toEqual({ texto: 'Activar plan', a: RUTA_DE_LOS_PLANES })
    expect(accionDelBloqueo(NEGOCIO_SUSPENDIDO, true)).toEqual({ texto: 'Ver mi plan', a: RUTA_DE_LOS_PLANES })
  })

  it('al que no es administrador no le ofrece un botón que no le sirve', () => {
    expect(accionDelBloqueo(NEGOCIO_SIN_PLAN_VIGENTE, false)).toBeUndefined()
  })
})

describe('cerrar el aviso por el día', () => {
  const porVencer = avisoDeCuenta(unPlan({ aviso: 'por_vencer' }), admin)!

  it('cerrado hoy no se ve; mañana vuelve', () => {
    const guardado = marcaDeCierre('negocio-1:' + porVencer.clave, '2026-09-15')
    expect(cerradoHoy(porVencer, guardado, '2026-09-15', 'negocio-1:')).toBe(true)
    expect(cerradoHoy(porVencer, guardado, '2026-09-16', 'negocio-1:')).toBe(false)
  })

  it('cerrar un aviso no esconde otro distinto, ni el de otro negocio', () => {
    const guardado = marcaDeCierre('negocio-1:' + porVencer.clave, '2026-09-15')
    const otroFin = avisoDeCuenta(unPlan({ aviso: 'por_vencer', pruebaHasta: '2026-09-27' }), admin)!
    expect(cerradoHoy(otroFin, guardado, '2026-09-15', 'negocio-1:')).toBe(false)
    expect(cerradoHoy(porVencer, guardado, '2026-09-15', 'negocio-2:')).toBe(false)
  })

  it('el rojo no se cierra nunca, aunque haya algo guardado', () => {
    const vencido = avisoDeCuenta(unPlan({ puedeOperar: false }), admin)!
    expect(cerradoHoy(vencido, marcaDeCierre(vencido.clave, '2026-09-15'), '2026-09-15')).toBe(false)
  })
})
