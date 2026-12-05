import { describe, expect, it } from 'vitest'
import { PLANES_EN_VENTA, type MiPlan } from '../api/plan'
import { CORREO_DE_SOPORTE, enlaceDeSoporte } from './soporte'
import type { PlanYConsumo } from '../api/sucursales'
import {
  anualDisponible,
  avisoDeCobroRechazado,
  avisoDelPlanQueNoSeVende,
  avisosDelCambio,
  avisoDeTope,
  ADICIONALES_POR_MES,
  cantidadesDeArranque,
  conCantidad,
  consumoConAdicionales,
  convieneElPack,
  detalleDelPlan,
  enElMesGratis,
  estadoDelPlan,
  filasParaElegir,
  lineasDeAdicionales,
  lineasDelCambio,
  MENSAJE_DE_VUELTA,
  mensajeDeAdicionalesListos,
  mensajeDeErrorDeAdicionales,
  montoDeAdicionales,
  pagoResuelto,
  parteDePagoVisible,
  pasarelaDisponible,
  puedeComprarAdicionales,
  rutaDeVuelta,
  seccionDePago,
  textoBajoElBotonDePago,
  textoDeAutorizacion,
  textoDeCancelacion,
  textoDeLaEspera,
  textoDelBotonDePago,
  textoDelMesGratis,
  textoDeLaPruebaQueSigue,
  textoDelPrimerCobro,
  textoDeLaBajaProgramada,
  textoDelProximoCobro,
  textoDeLaTarjeta,
  textoDelPlanActual,
  textoDeSuscripcionCancelada,
  vueltaDeLaPasarela,
} from './plan-y-cobro'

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
    pasarela: 'flow',
    suscripcion: null,
    ...cambios,
  }
}

const SUSCRITO = unPlan({
  estado: 'activo',
  pruebaHasta: '2026-08-20',
  pagadoHasta: '2026-10-15',
  graciaHasta: '2026-10-18',
  diasRestantes: 30,
  suscripcion: { estado: 'activa', tarjeta: { marca: 'Visa', ultimos4: '4242' }, proximoCobro: '2026-10-15' },
})

/** El mismo negocio suscrito, con el cobro del mes rechazado por la tarjeta. */
const RECHAZADO = unPlan({
  ...SUSCRITO,
  aviso: 'cobro_fallido',
  suscripcion: { ...SUSCRITO.suscripcion!, estado: 'con_problemas' },
})

/** Activo y sin fecha de pago: el caso de don Claudio (D6). */
const DON_CLAUDIO = unPlan({
  plan: 'inicio',
  estado: 'activo',
  pruebaHasta: '2026-08-01',
  pagadoHasta: null,
  graciaHasta: null,
  diasRestantes: null,
})

describe('la parte del pago', () => {
  it('en prueba, con la pasarela andando, ofrece pagar con tarjeta', () => {
    expect(seccionDePago(unPlan())).toBe('pagar')
  })

  it('con la pasarela apagada no ofrece el botón: ofrece el correo', () => {
    expect(seccionDePago(unPlan({ pasarela: 'apagada' }))).toBe('pasarela_apagada')
    expect(seccionDePago(unPlan({ estado: 'solo_lectura', puedeOperar: false, pasarela: 'apagada' }))).toBe(
      'pasarela_apagada',
    )
  })

  it('con la suscripción andando muestra la tarjeta, también si el cobro falló', () => {
    expect(seccionDePago(SUSCRITO)).toBe('suscripcion')
    expect(
      seccionDePago({ ...SUSCRITO, suscripcion: { ...SUSCRITO.suscripcion!, estado: 'con_problemas' } }),
    ).toBe('suscripcion')
  })

  it('con la tarjeta recién inscrita espera la confirmación, no ofrece pagar de nuevo', () => {
    expect(seccionDePago(unPlan({ suscripcion: { estado: 'pendiente', tarjeta: null, proximoCobro: null } }))).toBe(
      'pendiente',
    )
  })

  it('A DON CLAUDIO NO LE OFRECE PAGAR NADA, ni con la pasarela apagada', () => {
    expect(seccionDePago(DON_CLAUDIO)).toBe('al_dia')
    expect(seccionDePago({ ...DON_CLAUDIO, pasarela: 'apagada' })).toBe('al_dia')
    expect(parteDePagoVisible(DON_CLAUDIO, seccionDePago(DON_CLAUDIO), true)).toBe(false)
    expect(detalleDelPlan(DON_CLAUDIO)).toBeNull()
    expect(estadoDelPlan(DON_CLAUDIO)).toEqual({ texto: 'Activo', tono: 'green' })
  })

  it('el que pagó a mano sí puede dejar su tarjeta para el mes siguiente', () => {
    expect(seccionDePago(unPlan({ estado: 'activo', pagadoHasta: '2026-10-01' }))).toBe('pagar')
  })

  it('el que canceló vuelve a ver cómo pagar, y se le dice hasta cuándo sigue', () => {
    const cancelado = { ...SUSCRITO, suscripcion: { ...SUSCRITO.suscripcion!, estado: 'cancelada' as const } }
    expect(seccionDePago(cancelado)).toBe('pagar')
    expect(textoDeSuscripcionCancelada(cancelado)).toBe(
      'Cancelaste la suscripción. Tu plan sigue hasta el 15-10-2026 y no se te va a cobrar de nuevo.',
    )
    expect(textoDeSuscripcionCancelada(SUSCRITO)).toBeNull()
  })

  it('suspendido no se paga desde acá', () => {
    expect(seccionDePago(unPlan({ estado: 'suspendido', puedeOperar: false }))).toBe('suspendido')
  })

  it('al que no es administrador solo se le habla de pagar si el plan hay que activarlo', () => {
    const vencido = unPlan({ estado: 'solo_lectura', puedeOperar: false })
    const pagadoAMano = unPlan({ estado: 'activo', pagadoHasta: '2026-10-01' })
    expect(parteDePagoVisible(vencido, seccionDePago(vencido), false)).toBe(true)
    expect(parteDePagoVisible(pagadoAMano, seccionDePago(pagadoAMano), false)).toBe(false)
    expect(parteDePagoVisible(pagadoAMano, seccionDePago(pagadoAMano), true)).toBe(true)
    expect(parteDePagoVisible(SUSCRITO, seccionDePago(SUSCRITO), false)).toBe(false)
    expect(parteDePagoVisible(SUSCRITO, seccionDePago(SUSCRITO), true)).toBe(true)
    const suspendido = unPlan({ estado: 'suspendido', puedeOperar: false })
    expect(parteDePagoVisible(suspendido, seccionDePago(suspendido), false)).toBe(true)
    expect(parteDePagoVisible(DON_CLAUDIO, seccionDePago(DON_CLAUDIO), true)).toBe(false)
  })
})

describe('con la pasarela apagada no se ofrece nada que no se pueda hacer', () => {
  it('al negocio vencido se le da el correo, no el botón de pagar', () => {
    const vencido = unPlan({ estado: 'solo_lectura', puedeOperar: false, pasarela: 'apagada' })
    expect(seccionDePago(vencido)).toBe('pasarela_apagada')
  })

  it('a la suscripción que quedó sin pasarela no se le ofrece cambiar la tarjeta ni cancelar', () => {
    expect(pasarelaDisponible({ ...SUSCRITO, pasarela: 'apagada' })).toBe(false)
    expect(pasarelaDisponible(SUSCRITO)).toBe(true)
    expect(pasarelaDisponible(unPlan({ pasarela: 'simulada' }))).toBe(true)
  })

  it('al que quedó esperando su tarjeta sin pasarela se le da el correo, no un mensaje sin salida', () => {
    const pendiente = unPlan({
      pasarela: 'apagada',
      suscripcion: { estado: 'pendiente', tarjeta: null, proximoCobro: null },
    })
    expect(seccionDePago(pendiente)).toBe('pendiente')

    // Sin pasarela no hay dónde volver a inscribirla: en vez de dejarlo
    // esperando, el correo.
    const sinPasarela = textoDeLaEspera(pendiente, true)
    expect(sinPasarela.espera).not.toContain('intentarlo de nuevo')
    expect(sinPasarela.ayuda).toContain(CORREO_DE_SOPORTE)

    // Con pasarela, lo de siempre: se puede reintentar y no hay correo que dar.
    const conPasarela = textoDeLaEspera({ ...pendiente, pasarela: 'flow' }, true)
    expect(conPasarela.espera).toContain('intentarlo de nuevo')
    expect(conPasarela.ayuda).toBeNull()

    // Al cajero no se le pide escribir: el que paga es el dueño.
    expect(textoDeLaEspera(pendiente, false).ayuda).toBeNull()
  })
})

describe('las palabras del pago', () => {
  it('el botón y la autorización dicen el monto de cada mes', () => {
    expect(textoDelBotonDePago(39990)).toBe('Pagar con tarjeta · $39.990 al mes')
    expect(textoDeAutorizacion(39990)).toBe('Autorizo el cargo mensual de $39.990 a mi tarjeta hasta que lo cancele')
  })

  it('la tarjeta, solo con marca y últimos cuatro', () => {
    expect(textoDeLaTarjeta(SUSCRITO)).toBe('Visa terminada en 4242')
    expect(textoDeLaTarjeta({ ...SUSCRITO, suscripcion: { ...SUSCRITO.suscripcion!, tarjeta: null } })).toBe(
      'Tarjeta inscrita',
    )
  })

  it('el próximo cobro dice la fecha y el precio del plan', () => {
    expect(textoDelProximoCobro(SUSCRITO)).toBe('Próximo cobro el 15-10-2026 · $39.990')
    expect(textoDelProximoCobro(unPlan())).toBeNull()
  })

  it('CANCELAR DICE HASTA QUÉ FECHA SIGUE EL PLAN', () => {
    expect(textoDeCancelacion(SUSCRITO)).toBe(
      'Tu plan HiGestio sigue activo hasta el 15-10-2026. No se te va a cobrar de nuevo, y después de esa fecha tu negocio pasa a modo consulta: puedes mirar y bajar todo, pero no vender.',
    )
  })

  it('ningún texto de la pestaña usa guiones', () => {
    const textos = [
      textoDelBotonDePago(39990),
      textoDeAutorizacion(39990),
      textoDeCancelacion(SUSCRITO),
      detalleDelPlan(unPlan()) ?? '',
      detalleDelPlan(unPlan({ aviso: 'en_gracia' })) ?? '',
    ]
    for (const texto of textos) expect(texto.replace(/\d{2}-\d{2}-\d{4}/g, '')).not.toMatch(/[-–—]/)
  })
})

describe('el estado y su detalle', () => {
  it('en prueba dice cuándo termina y cuántos días quedan', () => {
    expect(estadoDelPlan(unPlan())).toEqual({ texto: 'En prueba', tono: 'gray' })
    expect(detalleDelPlan(unPlan())).toBe('Tu prueba termina el 20-09-2026. Te quedan 5 días.')
    expect(detalleDelPlan(unPlan({ diasRestantes: 1 }))).toBe('Tu prueba termina el 20-09-2026. Te queda 1 día.')
  })

  it('con los días en negativo la prueba ya terminó, aunque el aviso sea otro', () => {
    const conCobroFallido = unPlan({
      aviso: 'cobro_fallido',
      pruebaHasta: '2026-09-12',
      graciaHasta: '2026-09-15',
      diasRestantes: -3,
    })
    expect(detalleDelPlan(conCobroFallido)).toBe(
      'Tu prueba terminó el 12-09-2026. Puedes seguir vendiendo hasta el 15-09-2026.',
    )
    expect(detalleDelPlan(unPlan({ pruebaHasta: '2026-09-15', diasRestantes: 0 }))).toBe('Tu prueba termina hoy.')
  })

  it('en gracia dice hasta cuándo puede vender', () => {
    const enGracia = unPlan({ aviso: 'en_gracia', pruebaHasta: '2026-09-12', graciaHasta: '2026-09-15' })
    expect(estadoDelPlan(enGracia)).toEqual({ texto: 'Prueba terminada', tono: 'red' })
    expect(detalleDelPlan(enGracia)).toBe('Tu prueba terminó el 12-09-2026. Puedes seguir vendiendo hasta el 15-09-2026.')
  })

  it('modo consulta y suspendido, en rojo', () => {
    expect(estadoDelPlan(unPlan({ estado: 'solo_lectura' }))).toEqual({ texto: 'Modo consulta', tono: 'red' })
    // Pagó, no renovó y lleva 15 días o más (02-11-2026).
    const enPausa = unPlan({
      estado: 'activo',
      pruebaHasta: null,
      pagadoHasta: '2026-09-10',
      graciaHasta: '2026-10-10',
      aviso: 'en_pausa',
      soloVender: true,
    })
    expect(estadoDelPlan(enPausa)).toEqual({ texto: 'Solo vender', tono: 'red' })
    expect(detalleDelPlan(enPausa)).toBe(
      'Tu plan venció el 10-09-2026. Por ahora solo puedes vender, emitir y cobrar, hasta el 10-10-2026.',
    )
    expect(estadoDelPlan(unPlan({ estado: 'suspendido' }))).toEqual({ texto: 'Suspendido', tono: 'red' })
  })

  it('con suscripción no repite fechas: la tarjeta ya las dice', () => {
    expect(detalleDelPlan(SUSCRITO)).toBe('Se paga solo con tu tarjeta, todos los meses.')
  })

  /**
   * Con el cobro rechazado la pantalla decía "Se paga solo con tu tarjeta, todos
   * los meses", que es justo lo que dejó de pasar.
   */
  it('con el cobro rechazado no dice que se paga solo: dice hasta cuándo está pagado', () => {
    expect(detalleDelPlan(RECHAZADO)).toBe('Pagado hasta el 15-10-2026.')
  })
})

describe('la tarjeta que rechazó el cobro', () => {
  it('dice qué pasó, hasta cuándo puede vender y qué hacer', () => {
    expect(avisoDeCobroRechazado(RECHAZADO)).toBe(
      'No pudimos cobrar tu tarjeta. Puedes seguir vendiendo hasta el 18-10-2026: actualízala antes de esa ' +
        'fecha para no quedar en modo consulta.',
    )
  })

  it('ya en modo consulta no promete un plazo que no hay', () => {
    expect(avisoDeCobroRechazado({ ...RECHAZADO, estado: 'solo_lectura', puedeOperar: false })).toBe(
      'No pudimos cobrar tu tarjeta y tu negocio quedó en modo consulta. Actualízala para volver a vender.',
    )
  })

  it('sin fechas del backend avisa igual, sin inventar una', () => {
    expect(avisoDeCobroRechazado({ ...RECHAZADO, graciaHasta: null, pagadoHasta: null })).toBe(
      'No pudimos cobrar tu tarjeta. Actualízala para que tu plan siga activo.',
    )
  })

  it('sin cobro rechazado no dice nada', () => {
    expect(avisoDeCobroRechazado(SUSCRITO)).toBeNull()
    expect(avisoDeCobroRechazado(unPlan())).toBeNull()
  })
})

describe('la vuelta de la pasarela', () => {
  it('lee el resultado y deja la dirección limpia', () => {
    expect(vueltaDeLaPasarela('?pestana=plan&suscripcion=ok')).toEqual({ resultado: 'ok', busquedaLimpia: '' })
    expect(vueltaDeLaPasarela('?pestana=plan&suscripcion=error')).toEqual({ resultado: 'error', busquedaLimpia: '' })
  })

  it('no inventa un resultado y conserva lo que no es suyo', () => {
    expect(vueltaDeLaPasarela('')).toEqual({ resultado: null, busquedaLimpia: '' })
    expect(vueltaDeLaPasarela('?suscripcion=quizas&otro=1')).toEqual({ resultado: null, busquedaLimpia: '?otro=1' })
  })

  it('la ruta de vuelta es la que espera la pestaña', () => {
    expect(vueltaDeLaPasarela(rutaDeVuelta('ok').split('?')[1]).resultado).toBe('ok')
  })

  it('se sigue esperando a la pasarela mientras la suscripción no existe o está pendiente', () => {
    expect(pagoResuelto(unPlan())).toBe(false)
    expect(pagoResuelto(unPlan({ suscripcion: { estado: 'pendiente', tarjeta: null, proximoCobro: null } }))).toBe(false)
    expect(pagoResuelto(SUSCRITO)).toBe(true)
    expect(pagoResuelto({ ...SUSCRITO, suscripcion: { ...SUSCRITO.suscripcion!, estado: 'con_problemas' } })).toBe(true)
  })
})

describe('el correo armado', () => {
  it('va a contacto@higestio.com con el negocio en el asunto', () => {
    const enlace = enlaceDeSoporte({ negocio: 'Almacén Rosa', subdominio: 'almacenrosa', pantalla: 'Configuración · Plan' })
    expect(enlace.startsWith('mailto:contacto@higestio.com?subject=')).toBe(true)
    expect(decodeURIComponent(enlace)).toContain('Ayuda · Almacén Rosa (almacenrosa)')
  })
})

describe('el plan que se vende: uno solo', () => {
  /** Un negocio que quedó en Pro, que ya no se vende (15-09-2026). Hoy solo el de prueba. */
  const EN_PRO = unPlan({ plan: 'pro' })

  it('es el código inicio', () => {
    expect(PLANES_EN_VENTA).toEqual(['inicio'])
  })

  it('EL QUE YA ESTÁ EN PRO LO VE ASÍ, y no se rompe sin el precio de Pro', () => {
    expect(textoDelPlanActual('pro')).toBe('Estás en el plan Pro (ya no se ofrece).')
    expect(textoDelPlanActual('inicio')).toBe('Estás en el plan HiGestio.')
    // Lo que todavía diga pyme es el plan único, y no "ya no se ofrece".
    expect(textoDelPlanActual('pyme')).toBe('Estás en el plan HiGestio.')
    // El backend manda precios solo del plan que se vende.
    const suscritoEnPro = {
      ...SUSCRITO,
      plan: 'pro' as const,
    }
    expect(textoDelProximoCobro(suscritoEnPro)).toBe('Próximo cobro el 15-10-2026')
    expect(textoDeCancelacion(suscritoEnPro)).toContain('Tu plan Pro sigue activo hasta el 15-10-2026.')
  })

  it('a Pro se le dice que active HiGestio, solo si le toca decidir y puede hacerlo', () => {
    const texto = 'El plan Pro ya no se ofrece: para seguir, activa HiGestio.'
    expect(avisoDelPlanQueNoSeVende(EN_PRO, true)).toBe(texto)
    expect(avisoDelPlanQueNoSeVende({ ...EN_PRO, estado: 'solo_lectura', puedeOperar: false }, true)).toBe(texto)
    expect(avisoDelPlanQueNoSeVende({ ...EN_PRO, pasarela: 'apagada' }, true)).toBe(texto)
    // El que no decide, o sin nada que decidir, solo ve el nombre.
    expect(avisoDelPlanQueNoSeVende(EN_PRO, false)).toBeNull()
    expect(avisoDelPlanQueNoSeVende({ ...SUSCRITO, plan: 'pro' }, true)).toBeNull()
    expect(avisoDelPlanQueNoSeVende({ ...EN_PRO, estado: 'solo_lectura', puedeOperar: false, pasarela: 'apagada' }, true)).toBeNull()
    expect(avisoDelPlanQueNoSeVende(unPlan(), true)).toBeNull()
    expect(avisoDelPlanQueNoSeVende(unPlan({ plan: 'pyme' }), true)).toBeNull()
  })
})

describe('pagar por año (11-10-2026)', () => {
  const CON_ANUAL = unPlan({
    preciosAnuales: { inicio: 399900 },
    mesGratisDelAnualHasta: '2026-10-20',
  })

  /** Eligió el anual, dejó la tarjeta y todavía no llega el primer cobro. */
  const EN_EL_MES_GRATIS = unPlan({
    ...CON_ANUAL,
    pruebaHasta: '2026-10-20',
    mesGratisDelAnualHasta: null,
    suscripcion: {
      estado: 'activa',
      periodicidad: 'anual',
      tarjeta: { marca: 'Visa', ultimos4: '4242' },
      proximoCobro: '2026-10-20',
      mesGratisHasta: '2026-10-20',
    },
  })

  const ANUAL_PAGADO = unPlan({
    ...SUSCRITO,
    preciosAnuales: { inicio: 399900 },
    suscripcion: { ...SUSCRITO.suscripcion!, periodicidad: 'anual', proximoCobro: '2027-10-15' },
  })

  it('se ofrece solo si el backend manda el precio anual: uno de antes no sabría cobrarlo', () => {
    expect(anualDisponible(CON_ANUAL, 'inicio')).toBe(true)
    expect(anualDisponible(unPlan(), 'inicio')).toBe(false)
    expect(anualDisponible(CON_ANUAL, null)).toBe(false)
  })

  it('el botón y la autorización dicen el monto del año', () => {
    expect(textoDelBotonDePago(399900, 'anual')).toBe('Pagar con tarjeta · $399.900 al año')
    expect(textoDeAutorizacion(399900, 'anual')).toBe('Autorizo el cargo anual de $399.900 a mi tarjeta hasta que lo cancele')
    expect(textoBajoElBotonDePago('inicio', 'anual')).toBe(
      'Plan HiGestio, IVA incluido. Pagas diez meses y usas doce: se cobra una vez al año a tu tarjeta.',
    )
    expect(textoBajoElBotonDePago('inicio', 'mensual')).toBe('Plan HiGestio, IVA incluido. Se cobra todos los meses a tu tarjeta.')
  })

  it('el mes gratis se promete solo pagando por año y solo si el backend dice que le toca', () => {
    expect(textoDelMesGratis(CON_ANUAL, 'anual')).toBe(
      'El primer mes es gratis: hoy no se te cobra nada, y el primer cobro es el 20-10-2026.',
    )
    expect(textoDelMesGratis(CON_ANUAL, 'mensual')).toBeNull()
    expect(textoDelMesGratis(unPlan({ ...CON_ANUAL, mesGratisDelAnualHasta: null }), 'anual')).toBeNull()
  })

  it('en el mes gratis la pestaña lo dice: el estado, hasta cuándo y que ese día es el primer cobro', () => {
    expect(enElMesGratis(EN_EL_MES_GRATIS)).toBe(true)
    expect(estadoDelPlan(EN_EL_MES_GRATIS)).toEqual({ texto: 'Mes gratis', tono: 'green' })
    expect(detalleDelPlan(EN_EL_MES_GRATIS)).toBe('Tu mes gratis va hasta el 20-10-2026. Ese día se hace el primer cobro.')
    expect(textoDelProximoCobro(EN_EL_MES_GRATIS)).toBe('Próximo cobro el 20-10-2026 · $399.900')
    // Sigue en la parte de la suscripción: tarjeta, cambiarla y cancelar.
    expect(seccionDePago(EN_EL_MES_GRATIS)).toBe('suscripcion')
  })

  it('cancelar en el mes gratis dice que no se cobra nada y desde cuándo pasa a modo consulta', () => {
    expect(textoDeCancelacion(EN_EL_MES_GRATIS)).toBe(
      'Tu mes gratis sigue hasta el 20-10-2026 y no se te va a cobrar nada. Después de esa fecha tu negocio pasa a modo consulta: puedes mirar y bajar todo, pero no vender.',
    )
  })

  it('el que ya paga por año lo ve: una vez al año, y el próximo cobro con el monto del año', () => {
    expect(detalleDelPlan(ANUAL_PAGADO)).toBe('Se paga solo con tu tarjeta, una vez al año.')
    expect(textoDelProximoCobro(ANUAL_PAGADO)).toBe('Próximo cobro el 15-10-2027 · $399.900')
    expect(enElMesGratis(ANUAL_PAGADO)).toBe(false)
  })

  it('al volver de la pasarela no promete un pago: con el mes gratis hoy no se cobra nada', () => {
    expect(MENSAJE_DE_VUELTA.ok).not.toMatch(/pago/i)
  })

  it('ningún texto del anual usa guiones', () => {
    const textos = [
      textoDelBotonDePago(399900, 'anual'),
      textoDeAutorizacion(399900, 'anual'),
      textoBajoElBotonDePago('inicio', 'anual'),
      textoDelMesGratis(CON_ANUAL, 'anual') ?? '',
      textoDeCancelacion(EN_EL_MES_GRATIS),
      detalleDelPlan(EN_EL_MES_GRATIS) ?? '',
      detalleDelPlan(ANUAL_PAGADO) ?? '',
    ]
    for (const texto of textos) expect(texto.replace(/\d{2}-\d{2}-\d{4}/g, '')).not.toMatch(/[-–—]/)
  })
})

describe('los topes y los adicionales (08-11-2026)', () => {
  const consumo = (cambios: Partial<PlanYConsumo> = {}): PlanYConsumo => ({
    plan: 'inicio',
    usuarios: { usado: 3, tope: 7 },
    locales: { usado: 1, tope: 2 },
    adicionales: { sucursales: 1, usuarios: 0, packs: 1 },
    montoMensualDeAdicionales: 24990,
    preciosAdicionales: { sucursal: 19990, usuario: 2000, packDeUsuarios: 5000 },
    documentosDelMes: 0,
    enPrueba: false,
    pruebaHasta: null,
    ...cambios,
  })

  it('al llegar al tope dice que escriba a soporte, y no invita a cambiar de plan', () => {
    const aviso = avisoDeTope('personas')
    expect(aviso).toBe(`Llegaste al tope. Para sumar más personas, escríbenos a ${CORREO_DE_SOPORTE}.`)
    expect(aviso).not.toMatch(/cambiar de plan|subir de plan/)
  })

  it('cada adicional dice cuántos tiene, su precio y lo que suma, con lo que manda el backend', () => {
    expect(lineasDeAdicionales(consumo())).toEqual([
      { nombre: 'Sucursal con 2 personas', cantidad: 1, precio: 19990, monto: 19990 },
      { nombre: 'Persona adicional', cantidad: 0, precio: 2000, monto: 0 },
      { nombre: 'Pack de 3 personas', cantidad: 1, precio: 5000, monto: 5000 },
    ])
  })

  it('el precio sale del backend aunque cambie, y la suma cierra con su total', () => {
    const lineas = lineasDeAdicionales(consumo({ preciosAdicionales: { sucursal: 100, usuario: 10, packDeUsuarios: 1 } }))!
    expect(lineas.map((l) => l.monto)).toEqual([100, 0, 1])
    const conLosReales = lineasDeAdicionales(consumo())!
    expect(conLosReales.reduce((total, l) => total + l.monto, 0)).toBe(consumo().montoMensualDeAdicionales)
  })

  it('sin adicionales, todo en cero; y un backend de antes no muestra precios inventados', () => {
    expect(lineasDeAdicionales(consumo({ adicionales: undefined }))?.map((l) => l.cantidad)).toEqual([0, 0, 0])
    expect(lineasDeAdicionales(consumo({ preciosAdicionales: undefined }))).toBeNull()
  })

  it('al que puede comprar lo manda a Adicionales, sin soporte', () => {
    const aviso = avisoDeTope('personas', true)
    expect(aviso).toBe('Llegaste al tope. Para sumar más personas, usa Adicionales, aquí abajo.')
    expect(aviso).not.toContain(CORREO_DE_SOPORTE)
  })

  it('dice que se pagan por mes, también con plan anual, sin mandar a soporte', () => {
    expect(ADICIONALES_POR_MES).toBe('Los adicionales se pagan por mes, también con plan anual.')
  })

  describe('comprar adicionales', () => {
    const precios = { sucursal: 19990, usuario: 2000, packDeUsuarios: 5000 }
    const cantidades = (sucursales: number, usuarios: number, packs: number) => ({ sucursales, usuarios, packs })

    it('arranca en lo contratado, o en la baja programada si la hay', () => {
      expect(cantidadesDeArranque(consumo())).toEqual(cantidades(1, 0, 1))
      expect(cantidadesDeArranque(consumo({ adicionalesProximos: cantidades(0, 0, 1) }))).toEqual(cantidades(0, 0, 1))
      expect(cantidadesDeArranque(consumo({ adicionales: undefined }))).toEqual(cantidades(0, 0, 0))
    })

    it('las filas traen el precio del backend', () => {
      expect(filasParaElegir(cantidades(1, 2, 3), precios)).toEqual([
        { clave: 'sucursales', nombre: 'Sucursal con 2 personas', cantidad: 1, precio: 19990 },
        { clave: 'usuarios', nombre: 'Persona adicional', cantidad: 2, precio: 2000 },
        { clave: 'packs', nombre: 'Pack de 3 personas', cantidad: 3, precio: 5000 },
      ])
    })

    it('el control no baja de 0 ni pasa de 999', () => {
      expect(conCantidad(cantidades(0, 1, 1), 'sucursales', -1).sucursales).toBe(0)
      expect(conCantidad(cantidades(0, 999, 1), 'usuarios', 1).usuarios).toBe(999)
      expect(conCantidad(cantidades(0, 1, 1), 'packs', 1)).toEqual(cantidades(0, 1, 2))
    })

    it('suma lo elegido con los precios', () => {
      expect(montoDeAdicionales(cantidades(1, 2, 1), precios)).toBe(19990 + 4000 + 5000)
      expect(montoDeAdicionales(cantidades(0, 0, 0), precios)).toBe(0)
    })

    it('sugiere el pack con 3 o más personas sueltas y solo si sale lo mismo o menos', () => {
      expect(convieneElPack(cantidades(0, 2, 0), precios)).toBe(false)
      expect(convieneElPack(cantidades(0, 3, 0), precios)).toBe(true)
      expect(convieneElPack(cantidades(0, 3, 0), { ...precios, packDeUsuarios: 6000 })).toBe(true)
      expect(convieneElPack(cantidades(0, 3, 0), { ...precios, packDeUsuarios: 6001 })).toBe(false)
    })

    it('la confirmación lista solo lo que cambia', () => {
      expect(lineasDelCambio(cantidades(1, 0, 1), cantidades(1, 2, 0))).toEqual([
        { nombre: 'Persona adicional', antes: 0, despues: 2 },
        { nombre: 'Pack de 3 personas', antes: 1, despues: 0 },
      ])
      expect(lineasDelCambio(cantidades(1, 0, 1), cantidades(1, 0, 1))).toEqual([])
    })

    it('si el total sube avisa el cobro, sin inventar el número', () => {
      expect(avisosDelCambio(consumo(), cantidades(1, 1, 1), precios)).toEqual([
        'Hoy se cobra lo proporcional a tu tarjeta',
      ])
    })

    it('si el total baja dice que dura lo pagado', () => {
      expect(avisosDelCambio(consumo(), cantidades(1, 0, 0), precios)).toEqual([
        'Lo que sacas te dura hasta que termine lo pagado',
      ])
    })

    it('si el total baja pero suma algo, avisa que eso también espera', () => {
      expect(avisosDelCambio(consumo(), cantidades(0, 1, 1), precios)).toEqual([
        'Lo que sacas te dura hasta que termine lo pagado',
        'Lo que sumas parte cuando termine lo pagado',
      ])
    })

    it('compara contra lo vigente, no contra la baja programada: deshacer la baja no cobra', () => {
      const conBaja = consumo({ adicionalesProximos: cantidades(0, 0, 1) })
      expect(avisosDelCambio(conBaja, cantidades(1, 0, 1), precios)).toEqual([])
      // Sube contra la baja, pero sigue bajo lo vigente: no hay cobro.
      expect(avisosDelCambio(conBaja, cantidades(0, 1, 1), precios)).toContain(
        'Lo que sacas te dura hasta que termine lo pagado',
      )
    })

    it('a igual total no avisa nada', () => {
      expect(avisosDelCambio(consumo(), cantidades(1, 0, 1), precios)).toEqual([])
    })

    it('en prueba no promete un cobro ni una baja a fin de período: rige de una, sin cobrar', () => {
      const enPrueba = consumo({ enPrueba: true })
      expect(avisosDelCambio(enPrueba, cantidades(2, 0, 1), precios)).toEqual(['Mientras estés en prueba no se cobra'])
      expect(avisosDelCambio(enPrueba, cantidades(0, 0, 0), precios)).toEqual(['Mientras estés en prueba no se cobra'])
    })

    it('sin prueba ni suscripción cobrando no se ofrece comprar', () => {
      const activo = (suscripcion: MiPlan['suscripcion']) => unPlan({ estado: 'activo', suscripcion })
      const con = (estado: 'pendiente' | 'activa' | 'cancelada' | 'con_problemas') =>
        activo({ estado, tarjeta: null, proximoCobro: null })
      expect(puedeComprarAdicionales(activo(null), consumo())).toBe(false)
      expect(puedeComprarAdicionales(con('pendiente'), consumo())).toBe(false)
      expect(puedeComprarAdicionales(con('cancelada'), consumo())).toBe(false)
      expect(puedeComprarAdicionales(con('activa'), consumo())).toBe(true)
      expect(puedeComprarAdicionales(con('con_problemas'), consumo())).toBe(true)
    })

    it('en prueba y en el mes gratis sí se ofrece: se guarda sin cobrar', () => {
      expect(puedeComprarAdicionales(unPlan(), consumo({ enPrueba: true }))).toBe(true)
      const mesGratis = unPlan({
        suscripcion: { estado: 'activa', periodicidad: 'anual', tarjeta: null, proximoCobro: '2026-12-08' },
      })
      expect(puedeComprarAdicionales(mesGratis, consumo())).toBe(true)
    })

    it('al terminar dice lo cobrado solo si hubo cobro', () => {
      expect(mensajeDeAdicionalesListos(1234)).toBe('Listo, cobramos $1.234 a tu tarjeta')
      expect(mensajeDeAdicionalesListos(0)).toBe('Listo')
    })

    it('la baja programada dice qué queda y desde cuándo', () => {
      expect(
        textoDeLaBajaProgramada({ adicionalesProximos: cantidades(1, 3, 0), adicionalesBajanEl: '2026-12-08' }),
      ).toBe('Desde el 08-12-2026: 1 sucursal y 3 personas adicionales.')
      expect(
        textoDeLaBajaProgramada({ adicionalesProximos: cantidades(2, 1, 1), adicionalesBajanEl: '2026-12-08' }),
      ).toBe('Desde el 08-12-2026: 2 sucursales, 1 persona adicional y 1 pack de 3 personas.')
      expect(
        textoDeLaBajaProgramada({ adicionalesProximos: cantidades(0, 0, 0), adicionalesBajanEl: '2026-12-08' }),
      ).toBe('Desde el 08-12-2026: sin adicionales.')
      expect(textoDeLaBajaProgramada({ adicionalesProximos: null, adicionalesBajanEl: null })).toBeNull()
    })

    it('la respuesta del backend pisa lo leído y no toca el resto', () => {
      const nuevo = consumoConAdicionales(consumo(), {
        adicionales: cantidades(1, 0, 1),
        adicionalesProximos: cantidades(0, 0, 0),
        adicionalesBajanEl: '2026-12-08',
        montoMensualDeAdicionales: 24990,
        cobradoAhora: 0,
      })
      expect(nuevo.adicionalesProximos).toEqual(cantidades(0, 0, 0))
      expect(nuevo.adicionalesBajanEl).toBe('2026-12-08')
      expect(nuevo.usuarios).toEqual(consumo().usuarios)
    })

    it('cada error en palabras simples', () => {
      const con = (status: number | null, codigo: string | null) => mensajeDeErrorDeAdicionales(status, codigo, 'otro')
      expect(con(409, 'COBRO_DE_ADICIONALES_RECHAZADO')).toBe('Tu tarjeta rechazó el cobro. No cambiamos nada.')
      expect(con(409, 'SUSCRIPCION_NO_VIGENTE')).toBe('Para sumar, primero activa tu plan con tarjeta.')
      const caida = 'No pudimos conectarnos con el pago. Intenta en unos minutos.'
      expect(con(409, 'PASARELA_APAGADA')).toBe(caida)
      expect(con(502, 'PASARELA_NO_RESPONDE')).toBe(caida)
      // El cliente convierte todo 5xx en un error sin código.
      expect(con(502, null)).toBe(caida)
      expect(con(400, 'DATOS_INVALIDOS')).toBe('otro')
      expect(con(403, null)).toBe('otro')
    })
  })
})

describe('pagar mensual en plena prueba no borra los días que quedaban (28-11-2026)', () => {
  const HOY = new Date('2026-09-05T15:00:00Z')
  const EN_PRUEBA = unPlan({ estado: 'trial', pruebaHasta: '2026-09-30T03:00:00.000Z' })

  it('antes de pagar dice que hoy no se cobra nada y que el primer cobro es el fin de la prueba', () => {
    expect(textoDeLaPruebaQueSigue(EN_PRUEBA, 'mensual', HOY)).toBe(
      'Tus días de prueba se respetan: hoy no se te cobra nada, y el primer cobro es el 30-09-2026.',
    )
    expect(textoDelPrimerCobro(EN_PRUEBA, 'mensual', HOY)).toBe(textoDeLaPruebaQueSigue(EN_PRUEBA, 'mensual', HOY))
  })

  it('no lo promete con la prueba vencida, fuera de prueba, si ya tuvo el mes gratis del anual, ni pagando por año', () => {
    expect(textoDeLaPruebaQueSigue(EN_PRUEBA, 'mensual', new Date('2026-10-01T12:00:00Z'))).toBeNull()
    expect(textoDeLaPruebaQueSigue(unPlan({ ...EN_PRUEBA, estado: 'solo_lectura' }), 'mensual', HOY)).toBeNull()
    const yaTuvoElMesGratis = unPlan({
      ...EN_PRUEBA,
      suscripcion: { estado: 'cancelada', tarjeta: null, proximoCobro: null, mesGratisHasta: '2026-09-30' },
    })
    expect(textoDeLaPruebaQueSigue(yaTuvoElMesGratis, 'mensual', HOY)).toBeNull()
    expect(textoDeLaPruebaQueSigue(EN_PRUEBA, 'anual', HOY)).toBeNull()
  })

  it('pagando por año sigue diciendo lo del mes gratis', () => {
    const conAnual = unPlan({ ...EN_PRUEBA, mesGratisDelAnualHasta: '2026-10-30' })
    expect(textoDelPrimerCobro(conAnual, 'anual', HOY)).toBe(textoDelMesGratis(conAnual, 'anual'))
  })
})
