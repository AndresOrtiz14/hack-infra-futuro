import {
  NOMBRE_DEL_PLAN,
  PLAN_UNICO,
  nombreParaMostrar,
  planRetirado,
  precioDelPlan,
  type MiPlan,
  type Periodicidad,
  type PlanEnVenta,
  type AdicionalesCambiados,
} from '../api/plan'
import type { AdicionalesDelNegocio, PlanYConsumo, PreciosAdicionales } from '../api/sucursales'
import { clp, fecha } from './format'
import { CORREO_DE_SOPORTE } from './soporte'

/**
 * LA PESTAÑA PLAN: QUÉ SE MUESTRA Y CON QUÉ PALABRAS (PRD del onboarding, O3-RF13).
 *
 * Todo lo que decide qué ve el dueño sobre su plan y su pago vive acá, sin
 * pantalla, para que cada caso quede en un test. Lo que más importa cuidar:
 * al único cliente real (activo y sin fecha de pago) no se le ofrece pagar
 * nada, y nadie paga sin haber leído cuánto se le va a cobrar y cada cuánto.
 */

/**
 * CADA CUÁNTO PAGA HOY: lo que dice su suscripción. Sin suscripción, o con un
 * backend de antes del 11-10-2026 que no lo manda, mensual.
 */
export function periodicidadDeLaSuscripcion(plan: MiPlan): Periodicidad {
  return plan.suscripcion?.periodicidad ?? 'mensual'
}

/**
 * EL MES GRATIS DEL ANUAL, CORRIENDO: eligió pagar por año, dejó la tarjeta y
 * todavía no llega el primer cobro. El negocio sigue en prueba hasta ese día.
 */
export function enElMesGratis(plan: MiPlan): boolean {
  return plan.estado === 'trial' && plan.suscripcion?.estado === 'activa'
}

/** El precio de un plan según cada cuánto se paga, si el backend lo mandó. Nunca un $0. */
export function precioSegun(plan: MiPlan, codigo: string, periodicidad: Periodicidad): number | null {
  return precioDelPlan(periodicidad === 'anual' ? plan.preciosAnuales : plan.precios, codigo)
}

/** ¿Se puede ofrecer pagar ese plan por año? Solo si el backend mandó su precio anual. */
export function anualDisponible(plan: MiPlan, codigo: PlanEnVenta | null): boolean {
  return codigo !== null && precioSegun(plan, codigo, 'anual') !== null
}

/** "al mes" o "al año", para poner después de un precio. */
export function porPeriodo(periodicidad: Periodicidad): string {
  return periodicidad === 'anual' ? 'al año' : 'al mes'
}

/** "Estás en el plan HiGestio." o, si ya no se vende, "Estás en el plan Pro (ya no se ofrece)." */
export function textoDelPlanActual(codigo: string): string {
  return `Estás en el plan ${nombreParaMostrar(codigo)}.`
}

/**
 * LA LÍNEA PARA EL NEGOCIO QUE QUEDÓ EN UN PLAN QUE YA NO SE VENDE, cuando le
 * toca activar el suyo: lo que paga es el plan único. Con la suscripción andando,
 * o sin nada que decidir, no se le dice nada más que el nombre.
 */
export function avisoDelPlanQueNoSeVende(plan: MiPlan, esAdmin: boolean): string | null {
  if (!esAdmin || !planRetirado(plan.plan)) return null
  const seccion = seccionDePago(plan)
  const puedePagar = seccion === 'pagar' || (seccion === 'pasarela_apagada' && plan.estado === 'trial')
  if (!puedePagar) return null
  return `El plan ${NOMBRE_DEL_PLAN[plan.plan]} ya no se ofrece: para seguir, activa ${NOMBRE_DEL_PLAN[PLAN_UNICO]}.`
}

/** Por dónde vuelve la pasarela: la pestaña Plan, con el resultado. */
export function rutaDeVuelta(resultado: 'ok' | 'error'): string {
  return `/configuracion?pestana=plan&suscripcion=${resultado}`
}

export type TonoDelEstado = 'green' | 'gray' | 'red' | 'amber'

/** La pastilla del estado del negocio, al lado del nombre del plan. */
export function estadoDelPlan(plan: MiPlan): { texto: string; tono: TonoDelEstado } {
  switch (plan.estado) {
    case 'trial':
      if (enElMesGratis(plan)) return { texto: 'Mes gratis', tono: 'green' }
      if (plan.aviso === 'en_gracia') return { texto: 'Prueba terminada', tono: 'red' }
      return { texto: 'En prueba', tono: plan.aviso === 'por_vencer' ? 'amber' : 'gray' }
    case 'activo':
      if (plan.aviso === 'en_pausa') return { texto: 'Solo vender', tono: 'red' }
      if (plan.aviso === 'en_gracia') return { texto: 'Pago atrasado', tono: 'red' }
      if (plan.aviso === 'cobro_fallido') return { texto: 'Cobro rechazado', tono: 'amber' }
      if (plan.aviso === 'por_vencer') return { texto: 'Por vencer', tono: 'amber' }
      return { texto: 'Activo', tono: 'green' }
    case 'solo_lectura':
      return { texto: 'Modo consulta', tono: 'red' }
    case 'suspendido':
      return { texto: 'Suspendido', tono: 'red' }
  }
}

/** La frase de debajo del nombre del plan. `null` cuando no hay nada que decir. */
export function detalleDelPlan(plan: MiPlan): string | null {
  const suscrito = plan.suscripcion?.estado === 'activa' || plan.suscripcion?.estado === 'con_problemas'
  switch (plan.estado) {
    case 'trial': {
      if (enElMesGratis(plan)) {
        const primerCobro = plan.suscripcion?.proximoCobro ?? plan.pruebaHasta
        return primerCobro ? `Tu mes gratis va hasta el ${fecha(primerCobro)}. Ese día se hace el primer cobro.` : null
      }
      if (plan.pruebaHasta === null) return null
      const dias = plan.diasRestantes
      // `diasRestantes` es negativo cuando la fecha ya pasó (el backend lo
      // cuenta en días de calendario chilenos): ahí la prueba "terminó".
      if (plan.aviso === 'en_gracia' || (dias !== null && dias < 0)) {
        return `Tu prueba terminó el ${fecha(plan.pruebaHasta)}.${plan.graciaHasta ? ` Puedes seguir vendiendo hasta el ${fecha(plan.graciaHasta)}.` : ''}`
      }
      if (dias === 0) return 'Tu prueba termina hoy.'
      const quedan = dias === null ? '' : dias === 1 ? ' Te queda 1 día.' : ` Te quedan ${dias} días.`
      return `Tu prueba termina el ${fecha(plan.pruebaHasta)}.${quedan}`
    }
    case 'activo':
      // Con el cobro rechazado NO se dice "se paga solo todos los meses": es
      // justo lo que dejó de pasar. Lo que corresponde ahí es hasta cuándo
      // está pagado; lo demás lo dice el aviso de la tarjeta rechazada.
      if (suscrito && plan.suscripcion?.estado === 'activa') {
        return periodicidadDeLaSuscripcion(plan) === 'anual'
          ? 'Se paga solo con tu tarjeta, una vez al año.'
          : 'Se paga solo con tu tarjeta, todos los meses.'
      }
      if (plan.pagadoHasta === null) return null
      if (plan.aviso === 'en_pausa') {
        return `Tu plan venció el ${fecha(plan.pagadoHasta)}. Por ahora solo puedes vender, emitir y cobrar${plan.graciaHasta ? `, hasta el ${fecha(plan.graciaHasta)}` : ''}.`
      }
      if (plan.aviso === 'en_gracia') {
        const pausa = plan.pausaDesde ? ` Desde el ${fecha(plan.pausaDesde)}, solo vender.` : ''
        return `Tu plan venció el ${fecha(plan.pagadoHasta)}.${plan.graciaHasta ? ` Puedes seguir vendiendo hasta el ${fecha(plan.graciaHasta)}.` : ''}${pausa}`
      }
      return `Pagado hasta el ${fecha(plan.pagadoHasta)}.`
    case 'solo_lectura':
      return 'Puedes mirar y bajar todo, pero para vender tienes que activar un plan.'
    case 'suspendido':
      return 'Puedes mirar y bajar todo, pero no vender.'
  }
}

/**
 * QUÉ SE MUESTRA EN LA PARTE DEL PAGO.
 *
 * - `suscripcion`: ya paga con tarjeta. La tarjeta, el próximo cobro, cambiarla o cancelar.
 * - `pendiente`: inscribió la tarjeta y la pasarela todavía no confirma.
 * - `pagar`: el botón de pagar con tarjeta.
 * - `pasarela_apagada`: todavía no se cobra con tarjeta; el correo para activarlo a mano.
 * - `suspendido`: no se paga desde acá; el correo.
 * - `al_dia`: activo y sin fecha de pago. NO SE LE OFRECE PAGAR NADA: es don
 *   Claudio, o una activación antigua, y ofrecerle cobrarle lo que no debe es
 *   el peor mensaje posible para el único cliente real (D6).
 */
export type SeccionDePago = 'suscripcion' | 'pendiente' | 'pagar' | 'pasarela_apagada' | 'suspendido' | 'al_dia'

export function seccionDePago(plan: MiPlan): SeccionDePago {
  if (plan.estado === 'suspendido') return 'suspendido'
  const suscripcion = plan.suscripcion?.estado
  if (suscripcion === 'activa' || suscripcion === 'con_problemas') return 'suscripcion'
  if (suscripcion === 'pendiente') return 'pendiente'
  if (plan.estado === 'activo' && plan.pagadoHasta === null && suscripcion !== 'cancelada') return 'al_dia'
  if (plan.pasarela === 'apagada') return 'pasarela_apagada'
  return 'pagar'
}

/**
 * ¿SE MUESTRA LA PARTE DEL PAGO? Al administrador, siempre que haya algo que
 * decir. Al resto solo lo que le sirve saber: que el negocio está suspendido,
 * o que hay que pedirle al dueño que active el plan. La tarjeta del dueño y sus
 * cobros no son cosa del cajero, y a un cajero de un negocio activo no se le
 * habla de pagar.
 */
export function parteDePagoVisible(plan: MiPlan, seccion: SeccionDePago, esAdmin: boolean): boolean {
  if (seccion === 'al_dia') return false
  if (esAdmin) return true
  if (seccion === 'suspendido') return true
  if (seccion === 'pagar' || seccion === 'pasarela_apagada') return plan.estado !== 'activo'
  return false
}

/**
 * ¿HAY PASARELA A DÓNDE IR? Con la pasarela apagada no existe la página donde
 * se inscribe una tarjeta, así que pagar, cambiarla y cancelar responden todos
 * 409 `PASARELA_APAGADA`. Los botones que llevan ahí no se muestran: lo que
 * queda es el correo. Vale también para el negocio que ya tenía una
 * suscripción andando cuando la pasarela se apagó.
 */
export function pasarelaDisponible(plan: MiPlan): boolean {
  return plan.pasarela !== 'apagada'
}

/**
 * Cuando la suscripción sigue viva pero la pasarela no está para tocarla. La
 * dirección va escrita en el texto: la pantalla la dibuja como enlace con
 * `TextoConCorreo`.
 */
export const SUSCRIPCION_SIN_PASARELA = `El pago con tarjeta está en pausa. Para cambiar tu tarjeta o cancelar, escríbenos a ${CORREO_DE_SOPORTE}.`

/**
 * QUÉ SE LE DICE AL QUE QUEDÓ ESPERANDO LA CONFIRMACIÓN DE SU TARJETA.
 *
 * Con pasarela, que puede volver a inscribirla (y el botón está ahí). Sin
 * pasarela no hay dónde intentarlo: la inscripción quedó a medias y la tarjeta
 * puede estar inscrita o no, así que en vez de dejar al dueño esperando un
 * mensaje sin salida se le da el correo. Al cajero no se le pide escribir: el
 * que paga es el dueño, y el resto de la pantalla ya le dice eso.
 */
export function textoDeLaEspera(plan: MiPlan, esAdmin: boolean): { espera: string; ayuda: string | null } {
  const espera = 'Estamos esperando que la pasarela confirme tu tarjeta.'
  if (pasarelaDisponible(plan)) {
    return { espera: `${espera} Si no terminaste de inscribirla, puedes intentarlo de nuevo.`, ayuda: null }
  }
  return {
    espera,
    ayuda: esAdmin
      ? `El pago con tarjeta está en pausa. Para saber en qué quedó tu tarjeta, escríbenos a ${CORREO_DE_SOPORTE}.`
      : null,
  }
}

export function textoDelBotonDePago(precio: number, periodicidad: Periodicidad = 'mensual'): string {
  return `Pagar con tarjeta · ${clp(precio)} ${porPeriodo(periodicidad)}`
}

export function textoDeAutorizacion(precio: number, periodicidad: Periodicidad = 'mensual'): string {
  return `Autorizo el cargo ${periodicidad === 'anual' ? 'anual' : 'mensual'} de ${clp(precio)} a mi tarjeta hasta que lo cancele`
}

export const PUEDES_CANCELAR = 'Puedes cancelar cuando quieras desde esta misma pantalla.'

/** Debajo del botón de pagar: qué plan, cada cuánto se cobra y, el anual, lo que ahorra. */
export function textoBajoElBotonDePago(codigo: PlanEnVenta, periodicidad: Periodicidad): string {
  return periodicidad === 'anual'
    ? `Plan ${NOMBRE_DEL_PLAN[codigo]}, IVA incluido. Pagas diez meses y usas doce: se cobra una vez al año a tu tarjeta.`
    : `Plan ${NOMBRE_DEL_PLAN[codigo]}, IVA incluido. Se cobra todos los meses a tu tarjeta.`
}

/**
 * EL MES GRATIS, DICHO ANTES DE PAGAR: hoy no se cobra nada, y qué día sí.
 * Solo pagando por año y solo si le toca (el backend manda la fecha). `null`
 * en cualquier otro caso: no se promete lo que no va a pasar.
 */
export function textoDelMesGratis(plan: MiPlan, periodicidad: Periodicidad): string | null {
  if (periodicidad !== 'anual' || !plan.mesGratisDelAnualHasta) return null
  return `El primer mes es gratis: hoy no se te cobra nada, y el primer cobro es el ${fecha(plan.mesGratisDelAnualHasta)}.`
}

/**
 * EL QUE PAGA MENSUAL EN PLENA PRUEBA NO PIERDE LOS DÍAS QUE LE QUEDABAN
 * (28-11-2026). El backend corre el primer cobro al día en que termina la
 * prueba, como ya hacía el anual con su mes gratis; antes cobraba ese día y el
 * pago borraba la prueba. Esto lo dice antes de pagar. `null` si no aplica: con
 * la prueba vencida, o si ya recibió el mes gratis del anual, se cobra al tiro.
 */
export function textoDeLaPruebaQueSigue(plan: MiPlan, periodicidad: Periodicidad, ahora: Date = new Date()): string | null {
  if (periodicidad !== 'mensual' || plan.estado !== 'trial' || !plan.pruebaHasta) return null
  if (plan.suscripcion?.mesGratisHasta) return null
  if (new Date(plan.pruebaHasta).getTime() <= ahora.getTime()) return null
  return `Tus días de prueba se respetan: hoy no se te cobra nada, y el primer cobro es el ${fecha(plan.pruebaHasta)}.`
}

/** Lo que se dice del primer cobro antes de pagar: el mes gratis del anual, o la prueba que sigue del mensual. */
export function textoDelPrimerCobro(plan: MiPlan, periodicidad: Periodicidad, ahora: Date = new Date()): string | null {
  return textoDelMesGratis(plan, periodicidad) ?? textoDeLaPruebaQueSigue(plan, periodicidad, ahora)
}

/** La tarjeta, sin nada más que marca y últimos cuatro. */
export function textoDeLaTarjeta(plan: MiPlan): string {
  const tarjeta = plan.suscripcion?.tarjeta
  return tarjeta ? `${tarjeta.marca} terminada en ${tarjeta.ultimos4}` : 'Tarjeta inscrita'
}

export function textoDelProximoCobro(plan: MiPlan): string | null {
  const proximo = plan.suscripcion?.proximoCobro
  if (!proximo || plan.suscripcion?.estado !== 'activa') return null
  // El precio de un plan que ya no se vende no viene: se dice la fecha y nada
  // más, antes que un "$0" que no es lo que se va a cobrar. El anual cobra el año.
  const precio = precioSegun(plan, plan.plan, periodicidadDeLaSuscripcion(plan))
  return `Próximo cobro el ${fecha(proximo)}${precio === null ? '' : ` · ${clp(precio)}`}`
}

/**
 * LA TARJETA RECHAZÓ EL COBRO: QUÉ PASÓ, HASTA CUÁNDO PUEDE VENDER Y QUÉ HACER.
 *
 * Decía "Actualízala para que tu plan siga activo" y nada más. Sin fecha, eso se
 * deja para después, y el dueño se enteraba del plazo el día que ya no podía
 * vender. La fecha es `graciaHasta`, que es el día en que el barrido lo pasa a
 * modo consulta; si ya pasó a modo consulta, no hay plazo que prometer.
 *
 * `null` cuando el cobro no está rechazado: no hay nada que decir.
 */
export function avisoDeCobroRechazado(plan: MiPlan): string | null {
  if (plan.suscripcion?.estado !== 'con_problemas') return null
  if (!plan.puedeOperar) {
    return 'No pudimos cobrar tu tarjeta y tu negocio quedó en modo consulta. Actualízala para volver a vender.'
  }
  const hasta = plan.graciaHasta ?? plan.pagadoHasta
  if (hasta === null) return 'No pudimos cobrar tu tarjeta. Actualízala para que tu plan siga activo.'
  return (
    `No pudimos cobrar tu tarjeta. Puedes seguir vendiendo hasta el ${fecha(hasta)}: actualízala antes de esa ` +
    'fecha para no quedar en modo consulta.'
  )
}

/**
 * LA CONFIRMACIÓN DE CANCELAR DICE HASTA CUÁNDO SIGUE EL PLAN. Cancelar no
 * corta lo que ya se pagó (O3-RF8): lo que el dueño necesita saber antes de
 * apretar es qué día deja de vender.
 */
export function textoDeCancelacion(plan: MiPlan): string {
  const consulta = 'puedes mirar y bajar todo, pero no vender.'
  if (enElMesGratis(plan)) {
    const hasta = plan.suscripcion?.proximoCobro ?? plan.pruebaHasta
    const sigue = hasta ? `Tu mes gratis sigue hasta el ${fecha(hasta)}` : 'Tu mes gratis sigue hasta que termine'
    return `${sigue} y no se te va a cobrar nada. Después de esa fecha tu negocio pasa a modo consulta: ${consulta}`
  }
  const hasta = plan.pagadoHasta ?? plan.suscripcion?.proximoCobro ?? null
  const nombre = NOMBRE_DEL_PLAN[plan.plan]
  const sigue = hasta
    ? `Tu plan ${nombre} sigue activo hasta el ${fecha(hasta)}.`
    : `Tu plan ${nombre} sigue activo hasta el final del período que ya pagaste.`
  return `${sigue} No se te va a cobrar de nuevo, y después de esa fecha tu negocio pasa a modo consulta: puedes mirar y bajar todo, pero no vender.`
}

/** Cuando la suscripción ya se canceló y el plan sigue corriendo. */
export function textoDeSuscripcionCancelada(plan: MiPlan): string | null {
  if (plan.suscripcion?.estado !== 'cancelada') return null
  return plan.pagadoHasta
    ? `Cancelaste la suscripción. Tu plan sigue hasta el ${fecha(plan.pagadoHasta)} y no se te va a cobrar de nuevo.`
    : 'Cancelaste la suscripción. No se te va a cobrar de nuevo.'
}

export const MENSAJE_DE_VUELTA: Record<'ok' | 'error', string> = {
  // No dice "se confirma el pago": el que eligió el anual con su mes gratis no
  // paga nada hoy, y lo que sigue lo cuenta la pestaña apenas la pasarela conteste.
  ok: 'Listo, tu tarjeta quedó inscrita. En unos segundos queda todo confirmado.',
  error: 'No se pudo inscribir tu tarjeta y no se te cobró nada. Puedes intentarlo de nuevo.',
}

/**
 * LO QUE TRAE LA DIRECCIÓN AL VOLVER DE LA PASARELA, y cómo queda limpia.
 *
 * Se limpia apenas se lee: si quedara `suscripcion=ok` en la dirección, cada
 * recarga de la pantalla volvería a decir "tu tarjeta quedó inscrita".
 */
export function vueltaDeLaPasarela(busqueda: string): { resultado: 'ok' | 'error' | null; busquedaLimpia: string } {
  const parametros = new URLSearchParams(busqueda)
  const crudo = parametros.get('suscripcion')
  const resultado = crudo === 'ok' ? 'ok' : crudo === 'error' ? 'error' : null
  parametros.delete('suscripcion')
  parametros.delete('pestana')
  const resto = parametros.toString()
  return { resultado, busquedaLimpia: resto === '' ? '' : `?${resto}` }
}

/**
 * ¿La pasarela ya contestó? Mientras la suscripción no exista o siga
 * pendiente, la pestaña vuelve a preguntar un rato: la vuelta del navegador
 * llega antes que la confirmación del cobro. Rechazado también es respuesta.
 */
export function pagoResuelto(plan: MiPlan): boolean {
  const estado = plan.suscripcion?.estado
  return estado === 'activa' || estado === 'con_problemas' || estado === 'cancelada'
}

/**
 * Lo que se dice al llegar al tope. El que puede comprar adicionales los tiene
 * más abajo en la misma pantalla; a los demás, y con un backend que no manda
 * precios, les queda soporte.
 */
export function avisoDeTope(unidad: string, puedeComprar = false): string {
  return puedeComprar
    ? `Llegaste al tope. Para sumar más ${unidad}, usa Adicionales, aquí abajo.`
    : `Llegaste al tope. Para sumar más ${unidad}, escríbenos a ${CORREO_DE_SOPORTE}.`
}

/** Un adicional en la pestaña Plan: cuántos tiene, cuánto cuesta y cuánto suma al mes. */
export interface LineaDeAdicional {
  nombre: string
  cantidad: number
  precio: number
  monto: number
}

export type ClaveDeAdicional = keyof AdicionalesDelNegocio

const CATALOGO_DE_ADICIONALES: {
  clave: ClaveDeAdicional
  nombre: string
  precio: (precios: PreciosAdicionales) => number
}[] = [
  { clave: 'sucursales', nombre: 'Sucursal con 2 personas', precio: (p) => p.sucursal },
  { clave: 'usuarios', nombre: 'Persona adicional', precio: (p) => p.usuario },
  { clave: 'packs', nombre: 'Pack de 3 personas', precio: (p) => p.packDeUsuarios },
]

const SIN_ADICIONALES: AdicionalesDelNegocio = { sucursales: 0, usuarios: 0, packs: 0 }

/** El máximo que acepta el backend por cada adicional. */
export const MAXIMO_POR_ADICIONAL = 999

/**
 * LOS ADICIONALES DEL NEGOCIO, con los precios que manda el backend: el monto
 * nunca se calcula con números escritos acá. `null` con un backend que todavía
 * no los manda, para no mostrar precios inventados.
 */
export function lineasDeAdicionales(consumo: PlanYConsumo): LineaDeAdicional[] | null {
  const precios = consumo.preciosAdicionales
  if (precios === undefined) return null
  const tiene = consumo.adicionales ?? SIN_ADICIONALES
  return CATALOGO_DE_ADICIONALES.map(({ clave, nombre, precio }) => ({
    nombre,
    cantidad: tiene[clave],
    precio: precio(precios),
    monto: tiene[clave] * precio(precios),
  }))
}

/** Bajo los adicionales, al que los compra. */
export const ADICIONALES_POR_MES = 'Los adicionales se pagan por mes, también con plan anual.'

export const SUMAR_PIDE_TARJETA = 'Para sumar, primero activa tu plan con tarjeta.'

/**
 * ¿SE LE OFRECE COMPRAR? En prueba y en el mes gratis se guarda sin cobrar; fuera
 * de eso el backend exige una suscripción cobrando, y sin ella contesta 409. No
 * se mira `tarjeta`: la pasarela puede no mandar sus datos y el cobro anda igual.
 */
export function puedeComprarAdicionales(plan: MiPlan, consumo: PlanYConsumo): boolean {
  if (consumo.enPrueba || enElMesGratis(plan)) return true
  return plan.suscripcion?.estado === 'activa' || plan.suscripcion?.estado === 'con_problemas'
}

/** Una fila para elegir: qué es, cuántos van elegidos y cuánto cuesta cada uno al mes. */
export function filasParaElegir(
  elegido: AdicionalesDelNegocio,
  precios: PreciosAdicionales,
): { clave: ClaveDeAdicional; nombre: string; cantidad: number; precio: number }[] {
  return CATALOGO_DE_ADICIONALES.map(({ clave, nombre, precio }) => ({
    clave,
    nombre,
    cantidad: elegido[clave],
    precio: precio(precios),
  }))
}

/** Desde dónde parte el control: la baja ya programada si la hay, y si no lo contratado. */
export function cantidadesDeArranque(consumo: PlanYConsumo): AdicionalesDelNegocio {
  return consumo.adicionalesProximos ?? consumo.adicionales ?? SIN_ADICIONALES
}

/** Suma o resta uno, sin salirse de lo que acepta el backend. */
export function conCantidad(
  elegido: AdicionalesDelNegocio,
  clave: ClaveDeAdicional,
  cambio: number,
): AdicionalesDelNegocio {
  return { ...elegido, [clave]: Math.min(MAXIMO_POR_ADICIONAL, Math.max(0, elegido[clave] + cambio)) }
}

/** Cuánto suman al mes unas cantidades, con los precios que manda el backend. */
export function montoDeAdicionales(cantidades: AdicionalesDelNegocio, precios: PreciosAdicionales): number {
  return CATALOGO_DE_ADICIONALES.reduce((total, { clave, precio }) => total + cantidades[clave] * precio(precios), 0)
}

/** Con 3 o más personas sueltas, si el pack sale lo mismo o menos. Solo se sugiere. */
export function convieneElPack(elegido: AdicionalesDelNegocio, precios: PreciosAdicionales): boolean {
  return elegido.usuarios >= 3 && precios.packDeUsuarios <= elegido.usuarios * precios.usuario
}

/** Lo que cambia entre dos elecciones, para la confirmación. */
export function lineasDelCambio(
  desde: AdicionalesDelNegocio,
  hasta: AdicionalesDelNegocio,
): { nombre: string; antes: number; despues: number }[] {
  return CATALOGO_DE_ADICIONALES.filter(({ clave }) => desde[clave] !== hasta[clave]).map(({ clave, nombre }) => ({
    nombre,
    antes: desde[clave],
    despues: hasta[clave],
  }))
}

/**
 * QUÉ SE AVISA ANTES DE CONFIRMAR. El backend decide por el total al mes contra
 * lo VIGENTE (no contra la baja programada desde la que parte el control), así
 * que acá se compara lo mismo: si no, se anunciaría un cobro que no va a ocurrir.
 *
 * El monto de lo proporcional no se dice porque el backend no lo da antes.
 * En prueba, y en el mes gratis del anual, se guarda sin cobrar y rige de una.
 * Cuando el total baja, TODO lo elegido espera al fin del período, también lo
 * que se sumó en el mismo cambio: hay que decirlo para que no lo busque hoy.
 */
export function avisosDelCambio(
  consumo: PlanYConsumo,
  elegido: AdicionalesDelNegocio,
  precios: PreciosAdicionales,
): string[] {
  const vigentes = consumo.adicionales ?? SIN_ADICIONALES
  const antes = montoDeAdicionales(vigentes, precios)
  const despues = montoDeAdicionales(elegido, precios)
  if (despues === antes) return []
  if (consumo.enPrueba) return ['Mientras estés en prueba no se cobra']
  if (despues > antes) return ['Hoy se cobra lo proporcional a tu tarjeta']
  const sumaAlgo = CATALOGO_DE_ADICIONALES.some(({ clave }) => elegido[clave] > vigentes[clave])
  return [
    'Lo que sacas te dura hasta que termine lo pagado',
    ...(sumaAlgo ? ['Lo que sumas parte cuando termine lo pagado'] : []),
  ]
}

export function mensajeDeAdicionalesListos(cobradoAhora: number): string {
  return cobradoAhora > 0 ? `Listo, cobramos ${clp(cobradoAhora)} a tu tarjeta` : 'Listo'
}

function enLista(partes: string[]): string {
  if (partes.length < 2) return partes.join('')
  return `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}`
}

/** "Desde el 08-12-2026: 1 sucursal y 3 personas adicionales." `null` sin baja programada. */
export function textoDeLaBajaProgramada({
  adicionalesProximos,
  adicionalesBajanEl,
}: Pick<PlanYConsumo, 'adicionalesProximos' | 'adicionalesBajanEl'>): string | null {
  if (!adicionalesProximos || !adicionalesBajanEl) return null
  const { sucursales, usuarios, packs } = adicionalesProximos
  const queda = [
    sucursales > 0 && `${sucursales} ${sucursales === 1 ? 'sucursal' : 'sucursales'}`,
    usuarios > 0 && `${usuarios} ${usuarios === 1 ? 'persona adicional' : 'personas adicionales'}`,
    packs > 0 && `${packs} ${packs === 1 ? 'pack' : 'packs'} de 3 personas`,
  ].filter((parte): parte is string => parte !== false)
  return `Desde el ${fecha(adicionalesBajanEl)}: ${queda.length === 0 ? 'sin adicionales' : enLista(queda)}.`
}

/** El consumo con lo que contestó el backend, para no mostrar lo de antes mientras se vuelve a leer. */
export function consumoConAdicionales(consumo: PlanYConsumo, cambio: AdicionalesCambiados): PlanYConsumo {
  return {
    ...consumo,
    adicionales: cambio.adicionales,
    adicionalesProximos: cambio.adicionalesProximos,
    adicionalesBajanEl: cambio.adicionalesBajanEl,
    montoMensualDeAdicionales: cambio.montoMensualDeAdicionales,
  }
}

/**
 * LOS ERRORES DE COMPRAR ADICIONALES, EN PALABRAS SIMPLES. El 502 se reconoce por
 * el status: el cliente convierte todo 5xx en un error sin código.
 */
export function mensajeDeErrorDeAdicionales(status: number | null, codigo: string | null, mensaje: string): string {
  if (codigo === 'COBRO_DE_ADICIONALES_RECHAZADO') return 'Tu tarjeta rechazó el cobro. No cambiamos nada.'
  if (codigo === 'SUSCRIPCION_NO_VIGENTE') return SUMAR_PIDE_TARJETA
  if (codigo === 'PASARELA_APAGADA' || codigo === 'PASARELA_NO_RESPONDE' || status === 502) {
    return 'No pudimos conectarnos con el pago. Intenta en unos minutos.'
  }
  return mensaje
}
