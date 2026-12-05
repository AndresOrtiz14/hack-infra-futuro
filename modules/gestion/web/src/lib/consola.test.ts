import { describe, expect, it } from 'vitest'
import type { NegocioDeLaPlataforma, PagoRegistrado } from '../api/plataforma'
import {
  accionesDeLaFila,
  coincideConLaBusqueda,
  cobroEnLaConsola,
  cuantosPorFiltro,
  cumpleElFiltro,
  esNuevoDeLaSemana,
  estadoEnLaConsola,
  lineaDelPlanQueNoSeVende,
  mensajeDelPago,
  montoSugerido,
  negociosParaLaConsola,
  opcionesDePlan,
  pruebaQueNoSeExtiende,
  resumenDelPago,
} from './consola'

/** 15-09-2026 al mediodía, hora local. */
const AHORA = new Date(2026, 8, 15, 12, 0)

/** Una fila con los nombres exactos de `GET /plataforma/negocios`. */
function unNegocio(cambios: Partial<NegocioDeLaPlataforma> = {}): NegocioDeLaPlataforma {
  return {
    id: 'n1',
    nombre: 'Almacén Rosa',
    subdominio: 'almacenrosa',
    rubro: 'almacen',
    plan: 'inicio',
    estado: 'trial',
    creadoEl: '2026-09-01T15:00:00.000Z',
    pruebaHasta: '2026-09-29',
    pagadoHasta: null,
    productos: 120,
    ventas: 40,
    ultimaVenta: '2026-09-14',
    correoDueno: 'rosa@correo.cl',
    correoConfirmado: true,
    suscripcion: null,
    aviso: null,
    diasRestantes: 14,
    ultimoCobro: null,
    graciaHasta: '2026-10-02',
    ...cambios,
  }
}

const EN_PRUEBA = unNegocio()
const POR_VENCER = unNegocio({ id: 'n2', pruebaHasta: '2026-09-19', aviso: 'por_vencer', diasRestantes: 4 })
const EN_GRACIA = unNegocio({ id: 'n3', pruebaHasta: '2026-09-13', aviso: 'en_gracia', diasRestantes: -2 })
const VENCIDO = unNegocio({ id: 'n4', estado: 'solo_lectura', pruebaHasta: '2026-09-01', aviso: 'vencido', diasRestantes: -14 })
const PAGADO_A_MANO = unNegocio({ id: 'n5', estado: 'activo', pruebaHasta: null, pagadoHasta: '2026-11-15', diasRestantes: 61 })
const CON_TARJETA = unNegocio({
  id: 'n6',
  estado: 'activo',
  pruebaHasta: null,
  pagadoHasta: '2026-09-17',
  diasRestantes: 2,
  suscripcion: { estado: 'activa', tarjeta: { marca: 'Visa', ultimos4: '4242' }, proximoCobro: '2026-09-17' },
})
const SUSPENDIDO = unNegocio({ id: 'n7', estado: 'suspendido', aviso: 'suspendido' })
/** Activo y sin fecha de pago: don Claudio (D6). */
const DON_CLAUDIO = unNegocio({
  id: 'n8',
  nombre: 'Botillería Don Claudio',
  estado: 'activo',
  pruebaHasta: null,
  pagadoHasta: null,
  diasRestantes: null,
})
const COBRO_RECHAZADO_CERCA = unNegocio({
  id: 'n9',
  estado: 'activo',
  pruebaHasta: null,
  pagadoHasta: '2026-09-20',
  diasRestantes: 5,
  aviso: 'cobro_fallido',
  suscripcion: { estado: 'con_problemas', tarjeta: { marca: 'Visa', ultimos4: '1111' }, proximoCobro: null },
})
const COBRO_RECHAZADO_LEJOS = unNegocio({ ...COBRO_RECHAZADO_CERCA, id: 'n10', pagadoHasta: '2026-10-10', diasRestantes: 25 })

const TODOS = [
  EN_PRUEBA,
  POR_VENCER,
  EN_GRACIA,
  VENCIDO,
  PAGADO_A_MANO,
  CON_TARJETA,
  SUSPENDIDO,
  DON_CLAUDIO,
  COBRO_RECHAZADO_CERCA,
  COBRO_RECHAZADO_LEJOS,
]
const ids = (filtro: Parameters<typeof cumpleElFiltro>[1]) =>
  TODOS.filter((n) => cumpleElFiltro(n, filtro)).map((n) => n.id)

describe('los filtros de la consola', () => {
  it('en prueba, vencidos y suspendidos salen del estado', () => {
    expect(ids('en_prueba')).toEqual(['n1', 'n2', 'n3'])
    expect(ids('vencidos')).toEqual(['n4'])
    expect(ids('suspendidos')).toEqual(['n7'])
  })

  it('POR VENCER sale del aviso del backend: por vencer, en gracia, y el cobro rechazado a 7 días o menos', () => {
    expect(ids('por_vencer')).toEqual(['n2', 'n3', 'n9'])
  })

  it('el que paga con tarjeta no está por vencer aunque se acerque el cobro: el backend no lo avisa', () => {
    expect(cumpleElFiltro(CON_TARJETA, 'por_vencer')).toBe(false)
  })

  it('PAGANDO: con fecha de pago o con tarjeta; don Claudio, activo sin fecha, no cuenta como que paga', () => {
    expect(ids('pagando')).toEqual(['n5', 'n6', 'n9', 'n10'])
    expect(cumpleElFiltro(DON_CLAUDIO, 'por_vencer')).toBe(false)
  })

  it('cuenta cuántos hay en cada filtro', () => {
    expect(cuantosPorFiltro(TODOS)).toEqual({
      todos: 10,
      en_prueba: 3,
      por_vencer: 3,
      vencidos: 1,
      pagando: 4,
      cobro_rechazado: 2,
      suspendidos: 1,
    })
  })
})

describe('el orden', () => {
  it('los nuevos de la semana van arriba, del más nuevo al más viejo', () => {
    const nuevoAyer = unNegocio({ id: 'a', creadoEl: '2026-09-14T15:00:00.000Z' })
    const nuevoHaceTres = unNegocio({ id: 'b', creadoEl: '2026-09-12T15:00:00.000Z' })
    const viejo = unNegocio({ id: 'c', creadoEl: '2026-08-01T15:00:00.000Z' })
    const { nuevos, resto } = negociosParaLaConsola([viejo, nuevoHaceTres, nuevoAyer], {
      filtro: 'todos',
      busqueda: '',
      ahora: AHORA,
    })
    expect(nuevos.map((n) => n.id)).toEqual(['a', 'b'])
    expect(resto.map((n) => n.id)).toEqual(['c'])
  })

  it('nuevo es de los últimos siete días de calendario, contando hoy', () => {
    expect(esNuevoDeLaSemana(unNegocio({ creadoEl: '2026-09-15T02:00:00' }), AHORA)).toBe(true)
    expect(esNuevoDeLaSemana(unNegocio({ creadoEl: '2026-09-09' }), AHORA)).toBe(true)
    expect(esNuevoDeLaSemana(unNegocio({ creadoEl: '2026-09-08T23:59:00' }), AHORA)).toBe(false)
  })

  it('el filtro y la búsqueda se aplican a los dos grupos', () => {
    const { nuevos, resto } = negociosParaLaConsola(TODOS, { filtro: 'en_prueba', busqueda: 'ROSA', ahora: AHORA })
    expect([...nuevos, ...resto].every((n) => n.estado === 'trial')).toBe(true)
  })
})

describe('la búsqueda', () => {
  it('encuentra por nombre sin tildes, por dirección y por el correo del dueño', () => {
    expect(coincideConLaBusqueda(EN_PRUEBA, 'almacen')).toBe(true)
    expect(coincideConLaBusqueda(EN_PRUEBA, 'ROSA')).toBe(true)
    expect(coincideConLaBusqueda(EN_PRUEBA, 'rosa@correo')).toBe(true)
    expect(coincideConLaBusqueda(unNegocio({ correoDueno: null }), 'rosa@correo')).toBe(false)
    expect(coincideConLaBusqueda(EN_PRUEBA, 'botilleria')).toBe(false)
    expect(coincideConLaBusqueda(EN_PRUEBA, '   ')).toBe(true)
  })
})

describe('el estado de cada fila', () => {
  it('toma el tono del aviso del backend y dice la fecha que importa', () => {
    expect(estadoEnLaConsola(EN_PRUEBA)).toEqual({ texto: 'En prueba', tono: 'gray', detalle: 'hasta el 29-09-2026' })
    expect(estadoEnLaConsola(POR_VENCER)).toEqual({ texto: 'En prueba', tono: 'amber', detalle: 'hasta el 19-09-2026' })
    expect(estadoEnLaConsola(EN_GRACIA)).toEqual({ texto: 'En prueba', tono: 'red', detalle: 'terminó el 13-09-2026' })
    expect(estadoEnLaConsola(unNegocio({ aviso: 'por_vencer', diasRestantes: 0 }))).toMatchObject({ detalle: 'termina hoy' })
    expect(estadoEnLaConsola(VENCIDO)).toEqual({ texto: 'Vencido', tono: 'red', detalle: 'desde el 01-09-2026' })
    expect(estadoEnLaConsola(PAGADO_A_MANO)).toEqual({ texto: 'Pagado', tono: 'green', detalle: 'hasta el 15-11-2026' })
    expect(estadoEnLaConsola(CON_TARJETA)).toEqual({
      texto: 'Paga con tarjeta',
      tono: 'green',
      detalle: 'próximo cobro el 17-09-2026',
    })
    expect(estadoEnLaConsola(COBRO_RECHAZADO_CERCA)).toEqual({
      texto: 'Cobro rechazado',
      tono: 'red',
      detalle: 'pagado hasta el 20-09-2026',
    })
    expect(estadoEnLaConsola(DON_CLAUDIO)).toEqual({ texto: 'Activo', tono: 'green', detalle: 'sin fecha de pago' })
    expect(estadoEnLaConsola(SUSPENDIDO)).toMatchObject({ texto: 'Suspendido', tono: 'red' })
  })
})

/**
 * Quién no está pagando y desde cuándo. La fecha sale del último cobro que sí
 * salió: hasta ahí quedó pagado, y desde ahí el negocio no paga.
 */
describe('cómo va el cobro de cada negocio', () => {
  /** Le rebotó la tarjeta y lo que había pagado ya se acabó: ese sí no está pagando. */
  const SIN_PAGAR = unNegocio({
    ...COBRO_RECHAZADO_CERCA,
    pagadoHasta: '2026-09-10',
    diasRestantes: -5,
    ultimoCobro: { fecha: '2026-08-10', monto: 59990, plan: 'inicio', cubreHasta: '2026-09-10' },
    graciaHasta: '2026-09-23',
  })

  it('dice desde cuándo no paga y cuántos días de gracia le quedan', () => {
    expect(cobroEnLaConsola(SIN_PAGAR, AHORA)).toEqual({
      problema: 'Sin pagar desde el 10-09-2026 · vende 8 días más',
      ultimoCobro: 'Último cobro: $59.990 el 10-08-2026',
    })
  })

  /**
   * Lo que pagó todavía no se acaba: la tarjeta rebotó, pero decir "sin pagar
   * desde" una fecha que no llegó se lee como que lleva un mes sin pagar. Pasa
   * con el rechazo antes de que termine el mes pagado, y pasa con el que paga
   * por transferencia después del rechazo: la suscripción sigue con problemas y
   * el último cobro queda cubriendo hasta el mes que viene.
   */
  it('con el cobro rechazado pero todavía pagado, no lo da por no pagando desde una fecha futura', () => {
    const pagoPorTransferencia = unNegocio({
      ...COBRO_RECHAZADO_CERCA,
      ultimoCobro: { fecha: '2026-09-15', monto: 59990, plan: 'inicio', cubreHasta: '2026-10-20' },
      graciaHasta: '2026-10-23',
    })

    expect(cobroEnLaConsola(pagoPorTransferencia, AHORA)).toEqual({
      problema: 'La tarjeta rechazó el cobro · vende 38 días más',
      ultimoCobro: 'Último cobro: $59.990 el 15-09-2026',
    })
    expect(cobroEnLaConsola(COBRO_RECHAZADO_CERCA, AHORA).problema).toBe(
      'La tarjeta rechazó el cobro · vende 17 días más',
    )
  })

  it('con la gracia ya pasada dice que no puede vender, y no un número de días negativo', () => {
    const sinGracia = unNegocio({ ...SIN_PAGAR, graciaHasta: '2026-09-12' })
    const vencido = unNegocio({ ...SIN_PAGAR, estado: 'solo_lectura' })
    const suspendido = unNegocio({ ...SIN_PAGAR, estado: 'suspendido', aviso: 'suspendido' })

    expect(cobroEnLaConsola(sinGracia, AHORA).problema).toBe('Sin pagar desde el 10-09-2026 · ya no puede vender')
    expect(cobroEnLaConsola(vencido, AHORA).problema).toBe('Sin pagar desde el 10-09-2026 · ya no puede vender')
    expect(cobroEnLaConsola(suspendido, AHORA).problema).toBe('Sin pagar desde el 10-09-2026 · ya no puede vender')
  })

  it('sin ningún cobro anotado cae en lo pagado, y si tampoco hay, lo dice sin fecha', () => {
    const sinUltimoCobro = unNegocio({ ...SIN_PAGAR, ultimoCobro: null })

    expect(cobroEnLaConsola(sinUltimoCobro, AHORA)).toEqual({
      problema: 'Sin pagar desde el 10-09-2026 · vende 8 días más',
      ultimoCobro: null,
    })
    const sinNada = unNegocio({ ...COBRO_RECHAZADO_CERCA, pagadoHasta: null, graciaHasta: null })
    expect(cobroEnLaConsola(sinNada, AHORA).problema).toBe('La tarjeta no pagó el mes · sigue vendiendo')
  })

  it('al que paga bien no le inventa un problema, pero sí muestra su último cobro', () => {
    const alDia = unNegocio({
      ...CON_TARJETA,
      ultimoCobro: { fecha: '2026-08-17', monto: 39990, plan: 'inicio', cubreHasta: '2026-09-17' },
    })

    expect(cobroEnLaConsola(alDia, AHORA)).toEqual({
      problema: null,
      ultimoCobro: 'Último cobro: $39.990 el 17-08-2026',
    })
    expect(cobroEnLaConsola(EN_PRUEBA, AHORA)).toEqual({ problema: null, ultimoCobro: null })
  })

  it('el filtro del cobro rechazado junta a los dos, esté o no cerca el vencimiento', () => {
    expect(ids('cobro_rechazado')).toEqual(['n9', 'n10'])
  })
})

describe('las acciones de la fila', () => {
  it('extender la prueba, con la regla del backend: en prueba, o vencido por la prueba sin haber pagado nunca', () => {
    expect(accionesDeLaFila(EN_PRUEBA)).toEqual({ extenderPrueba: true, suspender: true, reactivar: false })
    expect(accionesDeLaFila(VENCIDO)).toEqual({ extenderPrueba: true, suspender: true, reactivar: false })
    expect(accionesDeLaFila(unNegocio({ estado: 'solo_lectura', pagadoHasta: '2026-08-30' })).extenderPrueba).toBe(false)
    expect(accionesDeLaFila(PAGADO_A_MANO)).toEqual({ extenderPrueba: false, suspender: true, reactivar: false })
    expect(accionesDeLaFila(SUSPENDIDO)).toEqual({ extenderPrueba: false, suspender: false, reactivar: true })
  })

  it('el pago propone el precio por los meses, y se lee en una línea', () => {
    expect(montoSugerido(59990, 2)).toBe(119980)
    expect(montoSugerido(59990, 0)).toBe(0)
    expect(resumenDelPago('inicio', 2, 79980)).toBe('HiGestio · 2 meses · $79.980')
    expect(resumenDelPago('inicio', 1, 0)).toBe('HiGestio · 1 mes · $0')
  })
})

describe('después de registrar un pago', () => {
  const respuesta = (resultado: PagoRegistrado['resultado']): PagoRegistrado => ({
    resultado,
    pagoId: 'p1',
    tenantId: 'n1',
    plan: 'inicio',
    estado: 'activo',
    pagadoHasta: '2026-11-15T12:00:00.000Z',
    periodoDesde: '2026-09-15T12:00:00.000Z',
    periodoHasta: '2026-11-15T12:00:00.000Z',
  })

  it('registrado: dice hasta cuándo quedó pagado', () => {
    expect(mensajeDelPago(respuesta('registrado'), 'Almacén Rosa', 'inicio')).toBe(
      'Pago registrado: Almacén Rosa queda activo en el plan HiGestio hasta el 15-11-2026.',
    )
  })

  it('YA ESTABA: dice que ya estaba anotado, para que nadie lo registre de nuevo', () => {
    expect(mensajeDelPago(respuesta('ya_estaba'), 'Almacén Rosa', 'inicio')).toBe(
      'Ese pago ya estaba anotado y no se registró de nuevo. Almacén Rosa está en el plan HiGestio hasta el 15-11-2026.',
    )
  })
})

describe('cuando la prueba no se extiende', () => {
  it('al que ya pagó le dice que sus días se dan con un pago, que puede ser de $0, y ofrece registrarlo', () => {
    const pagoAntes = unNegocio({ estado: 'solo_lectura', pagadoHasta: '2026-08-30' })
    const respuesta = pruebaQueNoSeExtiende(pagoAntes, 'No se puede extender la prueba: el negocio ya pagó alguna vez.')
    expect(respuesta.ofrecerPago).toBe(true)
    expect(respuesta.texto).toContain('registrando un pago')
    expect(respuesta.texto).toContain('$0')
  })

  it('al suspendido no le ofrece un pago: muestra lo que dice el backend', () => {
    const mensaje = 'No se puede extender la prueba: el negocio está suspendido; reactívalo primero.'
    expect(pruebaQueNoSeExtiende(SUSPENDIDO, mensaje)).toEqual({ texto: mensaje, ofrecerPago: false })
  })
})

describe('los planes en la consola', () => {
  const EN_PRO = unNegocio({ id: 'pro1', nombre: 'Negocio de prueba', plan: 'pro', estado: 'activo', pruebaHasta: null })

  it('los selectores ofrecen solo el plan único, aunque los precios traigan Pro', () => {
    const opciones = opcionesDePlan({ inicio: 39990, pyme: 59990, pro: 154990 })
    expect(opciones).toEqual([{ codigo: 'inicio', texto: 'HiGestio · $39.990 al mes' }])
  })

  it('sin precio conocido, la opción va sin monto y no con $0', () => {
    expect(opcionesDePlan({})).toEqual([{ codigo: 'inicio', texto: 'HiGestio' }])
  })

  it('EL NEGOCIO QUE YA ESTÁ EN PRO: se nombra "Pro (ya no se ofrece)" y lo que se registre lo deja en lo que se elija', () => {
    expect(lineaDelPlanQueNoSeVende(EN_PRO)).toBe(
      'Hoy está en el plan Pro (ya no se ofrece). Lo que registres acá lo deja en el plan que elijas.',
    )
    expect(lineaDelPlanQueNoSeVende(EN_PRUEBA)).toBeNull()
    // Y el resto de la fila no se rompe.
    expect(estadoEnLaConsola(EN_PRO)).toMatchObject({ texto: 'Activo', tono: 'green' })
    expect(accionesDeLaFila(EN_PRO)).toEqual({ extenderPrueba: false, suspender: true, reactivar: false })
  })
})
