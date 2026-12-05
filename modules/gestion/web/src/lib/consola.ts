import type { NegocioDeLaPlataforma, PagoRegistrado } from '../api/plataforma'
import {
  NOMBRE_DEL_PLAN,
  PLANES_EN_VENTA,
  nombreDelPlan,
  nombreParaMostrar,
  precioDelPlan,
  planRetirado,
  type MiPlan,
  type PlanEnVenta,
} from '../api/plan'
import { clp, fecha, fechaLocal } from './format'

/**
 * LA CONSOLA DE LA PLATAFORMA: CÓMO SE ORDENA Y SE FILTRA (PRD del onboarding, O4-RF9).
 *
 * Las preguntas que se le hacen son cuatro: quién se registró esta semana,
 * quién está por vencer, quién paga y a quién le rebotó la tarjeta. Cada filtro
 * responde una, y la regla de cada uno vive acá para que quede escrita y
 * probada: "por vencer" que se equivoca es un negocio que se nos va sin que
 * nadie lo llame.
 *
 * Qué tan cerca está cada negocio de dejar de vender NO se calcula acá: lo trae
 * el backend en `aviso` y `diasRestantes`, con la misma regla que decide el
 * aviso que ve el propio negocio. Así la consola y el negocio no pueden decir
 * cosas distintas.
 */

export type FiltroDeLaConsola =
  | 'todos'
  | 'en_prueba'
  | 'por_vencer'
  | 'vencidos'
  | 'pagando'
  | 'cobro_rechazado'
  | 'suspendidos'

export const FILTROS: { id: FiltroDeLaConsola; nombre: string }[] = [
  { id: 'todos', nombre: 'Todos' },
  { id: 'en_prueba', nombre: 'En prueba' },
  { id: 'por_vencer', nombre: 'Por vencer' },
  { id: 'vencidos', nombre: 'Vencidos' },
  { id: 'pagando', nombre: 'Pagando' },
  { id: 'cobro_rechazado', nombre: 'Cobro rechazado' },
  { id: 'suspendidos', nombre: 'Suspendidos' },
]

const DIA_MS = 24 * 60 * 60 * 1000

/** Con cuántos días de anticipación se avisa, igual que el aviso del negocio (O2-RF9). */
export const DIAS_POR_VENCER = 7

/** Hasta cuántos días desde el alta un negocio es "nuevo de la semana". */
export const DIAS_DE_NUEVO = 7

/** La fecha que importa: la prueba si está en prueba, lo pagado si no. La misma regla del backend. */
export function finDelNegocio(negocio: NegocioDeLaPlataforma): string | null {
  if (negocio.estado === 'trial') return negocio.pruebaHasta
  if (negocio.estado === 'activo') return negocio.pagadoHasta
  return negocio.pagadoHasta ?? negocio.pruebaHasta
}

/**
 * POR VENCER: los que en días dejan de vender si nadie hace nada. Son los que
 * el backend marca por vencer o en gracia, y también el cobro rechazado cuando
 * lo pagado se acaba en 7 días o menos: el backend le da prioridad a ese aviso
 * sobre los otros dos, y sin esto el que más urge llamar no aparecería.
 */
export function estaPorVencer(negocio: NegocioDeLaPlataforma): boolean {
  if (negocio.aviso === 'por_vencer' || negocio.aviso === 'en_gracia' || negocio.aviso === 'en_pausa') return true
  return negocio.aviso === 'cobro_fallido' && negocio.diasRestantes !== null && negocio.diasRestantes <= DIAS_POR_VENCER
}

/**
 * EL COBRO DEL MES NO SALIÓ. Es lo que hay que llamar primero: el negocio sigue
 * vendiendo hasta que se le acabe la gracia y después queda en modo consulta.
 *
 * Lo dicen dos cosas que tienen que valer lo mismo: la suscripción quedó "con
 * problemas" (lo que sabe la pasarela) o el backend mandó el aviso de cobro
 * fallido (la misma regla que ve el negocio).
 */
export function elCobroNoSalio(negocio: NegocioDeLaPlataforma): boolean {
  return negocio.aviso === 'cobro_fallido' || negocio.suscripcion?.estado === 'con_problemas'
}

export function cumpleElFiltro(negocio: NegocioDeLaPlataforma, filtro: FiltroDeLaConsola): boolean {
  switch (filtro) {
    case 'todos':
      return true
    case 'en_prueba':
      return negocio.estado === 'trial'
    case 'por_vencer':
      return estaPorVencer(negocio)
    case 'vencidos':
      return negocio.estado === 'solo_lectura'
    case 'pagando': {
      // Activo SIN fecha de pago no cuenta: es una activación antigua o una
      // cortesía (D6), no alguien que paga.
      const suscripcion = negocio.suscripcion?.estado
      return (
        negocio.estado === 'activo' &&
        (negocio.pagadoHasta !== null || suscripcion === 'activa' || suscripcion === 'con_problemas')
      )
    }
    case 'cobro_rechazado':
      return elCobroNoSalio(negocio)
    case 'suspendidos':
      return negocio.estado === 'suspendido'
  }
}

export function cuantosPorFiltro(negocios: NegocioDeLaPlataforma[]): Record<FiltroDeLaConsola, number> {
  const cuenta = { todos: 0, en_prueba: 0, por_vencer: 0, vencidos: 0, pagando: 0, cobro_rechazado: 0, suspendidos: 0 }
  for (const negocio of negocios) {
    for (const { id } of FILTROS) if (cumpleElFiltro(negocio, id)) cuenta[id]++
  }
  return cuenta
}

/** Días de calendario entre dos momentos, en hora local (el cambio de hora no descuadra). */
function diasDeCalendario(desde: Date, hasta: Date): number {
  const inicio = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
  return Math.round((inicio(hasta) - inicio(desde)) / DIA_MS)
}

/** Se registró hoy o en los seis días anteriores: los últimos siete días de calendario. */
export function esNuevoDeLaSemana(negocio: NegocioDeLaPlataforma, ahora: Date): boolean {
  const dias = diasDeCalendario(fechaLocal(negocio.creadoEl), ahora)
  return dias >= 0 && dias < DIAS_DE_NUEVO
}

/** Busca por nombre, dirección, rubro o correo del dueño, sin importar tildes ni mayúsculas. */
export function coincideConLaBusqueda(negocio: NegocioDeLaPlataforma, busqueda: string): boolean {
  const limpiar = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
  const buscado = limpiar(busqueda.trim())
  if (buscado === '') return true
  return [negocio.nombre, negocio.subdominio, negocio.rubro, negocio.correoDueno ?? ''].some((campo) =>
    limpiar(campo).includes(buscado),
  )
}

const masNuevoPrimero = (a: NegocioDeLaPlataforma, b: NegocioDeLaPlataforma) =>
  fechaLocal(b.creadoEl).getTime() - fechaLocal(a.creadoEl).getTime()

/**
 * LOS NUEVOS DE LA SEMANA, ARRIBA. Son los que conviene llamar primero: se
 * registraron solos y todavía no sabemos si entendieron qué les falta.
 */
export function negociosParaLaConsola(
  negocios: NegocioDeLaPlataforma[],
  opciones: { filtro: FiltroDeLaConsola; busqueda: string; ahora: Date },
): { nuevos: NegocioDeLaPlataforma[]; resto: NegocioDeLaPlataforma[] } {
  const visibles = negocios
    .filter((n) => cumpleElFiltro(n, opciones.filtro))
    .filter((n) => coincideConLaBusqueda(n, opciones.busqueda))
    .sort(masNuevoPrimero)
  return {
    nuevos: visibles.filter((n) => esNuevoDeLaSemana(n, opciones.ahora)),
    resto: visibles.filter((n) => !esNuevoDeLaSemana(n, opciones.ahora)),
  }
}

export type TonoDeLaConsola = 'green' | 'gray' | 'red' | 'amber'

/** "hasta el 19-09-2026", "termina hoy" o "terminó el 13-09-2026", según los días que trae el backend. */
function cuandoTermina(fin: string | null, dias: number | null, verbos: { hoy: string; paso: string }): string | null {
  if (fin === null) return null
  if (dias !== null && dias < 0) return `${verbos.paso} el ${fecha(fin)}`
  if (dias === 0) return verbos.hoy
  return `hasta el ${fecha(fin)}`
}

/** El estado de un negocio en una pastilla y una línea chica con la fecha que importa. */
export function estadoEnLaConsola(negocio: NegocioDeLaPlataforma): {
  texto: string
  tono: TonoDeLaConsola
  detalle: string | null
} {
  const fin = finDelNegocio(negocio)
  const tonoPorAviso: TonoDeLaConsola | null =
    negocio.aviso === 'en_gracia' || negocio.aviso === 'en_pausa' ? 'red' : negocio.aviso === 'por_vencer' ? 'amber' : null
  switch (negocio.estado) {
    case 'trial':
      return {
        texto: 'En prueba',
        tono: tonoPorAviso ?? (negocio.aviso === 'cobro_fallido' ? 'red' : 'gray'),
        detalle: cuandoTermina(fin, negocio.diasRestantes, { hoy: 'termina hoy', paso: 'terminó' }),
      }
    case 'activo': {
      const suscripcion = negocio.suscripcion
      // Pagó, no renovó y lleva 15 días o más: solo vende (02-11-2026). Es lo que más urge llamar.
      if (negocio.aviso === 'en_pausa') {
        return { texto: 'Solo vender', tono: 'red', detalle: fin ? `venció el ${fecha(fin)}` : null }
      }
      if (negocio.aviso === 'cobro_fallido' || suscripcion?.estado === 'con_problemas') {
        return { texto: 'Cobro rechazado', tono: 'red', detalle: fin ? `pagado hasta el ${fecha(fin)}` : null }
      }
      if (suscripcion?.estado === 'activa') {
        return {
          texto: 'Paga con tarjeta',
          tono: 'green',
          detalle: suscripcion.proximoCobro ? `próximo cobro el ${fecha(suscripcion.proximoCobro)}` : null,
        }
      }
      if (fin === null) return { texto: 'Activo', tono: 'green', detalle: 'sin fecha de pago' }
      return {
        texto: 'Pagado',
        tono: tonoPorAviso ?? 'green',
        detalle: cuandoTermina(fin, negocio.diasRestantes, { hoy: 'vence hoy', paso: 'venció' }),
      }
    }
    case 'solo_lectura':
      return { texto: 'Vencido', tono: 'red', detalle: fin ? `desde el ${fecha(fin)}` : null }
    case 'suspendido':
      return { texto: 'Suspendido', tono: 'red', detalle: null }
    default:
      return { texto: String(negocio.estado) || 'Sin estado', tono: 'gray', detalle: null }
  }
}

export interface CobroEnLaConsola {
  /** La línea del que no está pagando, para mostrar en rojo. `null` si el cobro viene bien. */
  problema: string | null
  /** El último cobro que sí salió. `null` si nunca pagó nada. */
  ultimoCobro: string | null
}

/**
 * CÓMO VA EL COBRO DE UN NEGOCIO, en dos líneas.
 *
 * Es lo que Danilo necesita de un vistazo cuando alguien deja de pagar: desde
 * cuándo no paga y cuánto le queda antes de quedar en modo consulta. La fecha
 * "desde cuándo" no es un dato aparte: el último cobro que salió dejó pagado
 * hasta un día, y desde ese día el negocio no está pagando.
 *
 * El último cobro se muestra siempre que exista, aunque el cobro venga bien:
 * sirve para ver de una que al que dice "ya pagué" no le salió nada hace tres
 * meses.
 */
export function cobroEnLaConsola(negocio: NegocioDeLaPlataforma, ahora: Date): CobroEnLaConsola {
  const ultimo = negocio.ultimoCobro
  return {
    problema: elCobroNoSalio(negocio)
      ? `${desdeCuandoNoPaga(negocio, ahora)} · ${cuantoLeQueda(negocio, ahora)}`
      : null,
    ultimoCobro: ultimo === null ? null : `Último cobro: ${clp(ultimo.monto)} el ${fecha(ultimo.fecha)}`,
  }
}

/**
 * DESDE CUÁNDO NO PAGA, y solo si de verdad ya no paga.
 *
 * Lo que dejó pagado el último cobro puede no haberse acabado todavía: la
 * suscripción queda "con problemas" desde que la pasarela rechaza la tarjeta, y
 * también se queda así cuando el negocio paga por transferencia y la consola
 * anota el pago. En los dos casos la fecha cubierta está en el futuro, y decir
 * "sin pagar desde el 20-10-2026" un 15-09 se lee como que lleva un mes sin
 * pagar al que está pagado: en vez de eso se dice lo que pasó.
 */
function desdeCuandoNoPaga(negocio: NegocioDeLaPlataforma, ahora: Date): string {
  const cubierto = negocio.ultimoCobro?.cubreHasta ?? negocio.pagadoHasta
  if (cubierto === null) return 'La tarjeta no pagó el mes'
  if (diasDeCalendario(ahora, fechaLocal(cubierto)) > 0) return 'La tarjeta rechazó el cobro'
  return `Sin pagar desde el ${fecha(cubierto)}`
}

/** Cuánto le queda de gracia antes de quedar en modo consulta, en días de calendario. */
function cuantoLeQueda(negocio: NegocioDeLaPlataforma, ahora: Date): string {
  // Suspendido tampoco vende, y su gracia sigue corriendo en el papel.
  if (negocio.estado === 'solo_lectura' || negocio.estado === 'suspendido') return 'ya no puede vender'
  if (negocio.graciaHasta === null) return 'sigue vendiendo'
  const dias = diasDeCalendario(ahora, fechaLocal(negocio.graciaHasta))
  if (dias < 0) return 'ya no puede vender'
  if (dias === 0) return 'vende hasta hoy'
  return dias === 1 ? 'vende 1 día más' : `vende ${dias} días más`
}

/** Qué acciones tiene sentido ofrecer en la fila. */
export function accionesDeLaFila(negocio: NegocioDeLaPlataforma): {
  extenderPrueba: boolean
  suspender: boolean
  reactivar: boolean
} {
  return {
    // La misma regla del backend: se extiende la prueba del que está probando
    // o del que quedó en modo consulta POR LA PRUEBA. Al que pagó alguna vez
    // (o está activo) sus días se le dan registrando un pago, que puede ser de $0.
    extenderPrueba:
      negocio.estado === 'trial' || (negocio.estado === 'solo_lectura' && negocio.pagadoHasta === null),
    suspender: negocio.estado !== 'suspendido',
    reactivar: negocio.estado === 'suspendido',
  }
}

/** El monto que se propone al registrar un pago: el precio del plan por los meses. Se puede corregir. */
export function montoSugerido(precioMensual: number, meses: number): number {
  if (!Number.isFinite(precioMensual) || !Number.isFinite(meses) || meses < 1) return 0
  return Math.round(precioMensual * Math.floor(meses))
}

/** "HiGestio · 2 meses · $79.980", para el botón que confirma el pago. */
export function resumenDelPago(plan: string, meses: number, monto: number): string {
  const cuantos = meses === 1 ? '1 mes' : `${meses} meses`
  return `${nombreDelPlan(plan)} · ${cuantos} · ${clp(monto)}`
}

/**
 * LO QUE SE DICE DESPUÉS DE REGISTRAR UN PAGO. Si el backend contesta
 * `ya_estaba`, ese intento ya se había anotado (un doble clic, o un reintento
 * de algo que sí había llegado): se dice así, para que nadie lo registre de
 * nuevo "por las dudas".
 */
export function mensajeDelPago(respuesta: PagoRegistrado | undefined, negocio: string, planPedido: string): string {
  const plan = nombreDelPlan(respuesta?.plan ?? planPedido)
  const hasta = respuesta?.pagadoHasta ? ` hasta el ${fecha(respuesta.pagadoHasta)}` : ''
  if (respuesta?.resultado === 'ya_estaba') {
    return `Ese pago ya estaba anotado y no se registró de nuevo. ${negocio} está en el plan ${plan}${hasta}.`
  }
  return `Pago registrado: ${negocio} queda activo en el plan ${plan}${hasta}.`
}

/**
 * CUANDO LA PRUEBA NO SE EXTIENDE (409 `PRUEBA_NO_SE_EXTIENDE`).
 *
 * Al que ya pagó alguna vez, o está activo, no se le vuelve a dar prueba: sus
 * días se le dan registrando un pago, que puede ser de $0 con una nota. Se
 * dice eso y se ofrece el pago. Al suspendido no: primero hay que reactivarlo,
 * y eso lo dice el mensaje del backend.
 */
export function pruebaQueNoSeExtiende(
  negocio: NegocioDeLaPlataforma,
  mensajeDelBackend: string,
): { texto: string; ofrecerPago: boolean } {
  if (negocio.estado === 'suspendido') return { texto: mensajeDelBackend, ofrecerPago: false }
  return {
    texto: `${negocio.nombre} ya no está en prueba: pagó alguna vez o está activo. Sus días se dan registrando un pago, que puede ser de $0 con una nota que diga por qué.`,
    ofrecerPago: true,
  }
}

/**
 * LAS OPCIONES DE LOS SELECTORES DE PLAN DE LA CONSOLA (registrar un pago,
 * cambiar el plan): solo los que se venden, con su precio si se sabe. Aunque
 * los precios traigan uno que ya no se vende, ese no aparece.
 */
export function opcionesDePlan(precios: MiPlan['precios'] | null | undefined): { codigo: PlanEnVenta; texto: string }[] {
  return PLANES_EN_VENTA.map((codigo) => {
    const precio = precioDelPlan(precios, codigo)
    return { codigo, texto: precio === null ? NOMBRE_DEL_PLAN[codigo] : `${NOMBRE_DEL_PLAN[codigo]} · ${clp(precio)} al mes` }
  })
}

/**
 * LO QUE SE DICE EN LOS DIÁLOGOS DEL NEGOCIO QUE QUEDÓ EN UN PLAN QUE YA NO SE
 * VENDE: que está ahí, que ese plan no vuelve a ofrecerse, y que lo que se haga
 * lo deja en el plan que se elija. `null` si su plan se vende.
 */
export function lineaDelPlanQueNoSeVende(negocio: NegocioDeLaPlataforma): string | null {
  if (!planRetirado(negocio.plan)) return null
  return `Hoy está en el plan ${nombreParaMostrar(negocio.plan)}. Lo que registres acá lo deja en el plan que elijas.`
}
