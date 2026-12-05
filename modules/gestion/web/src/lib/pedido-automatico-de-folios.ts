/**
 * EL PEDIDO AUTOMÁTICO DE FOLIOS: QUE EL SISTEMA LE PIDA AL SII SOLO.
 *
 * La regla vive en el servidor y es esta: cada `cadaDias` mira cuántos folios
 * quedan de ese documento. Si quedan menos de `cantidad`, le pide `cantidad` al
 * SII. Si se están por acabar antes de la próxima revisión (menos de dos días
 * de ventas), los pide al tiro. Después de tres intentos seguidos que no
 * resultan se detiene, y se destraba volviendo a guardar.
 *
 * Acá vive todo lo que la pantalla le dice al dueño sobre esa regla, con los
 * valores que eligió: la frase de lo que va a pasar, para cuántos días le
 * alcanzan, las dos advertencias y el estado del último intento. Va fuera del
 * componente porque los componentes no se testean, y esto es justo lo que hay
 * que fijar: lo que el SII entrega no se devuelve, y los folios vencen a los
 * seis meses.
 */
import { cuantosFolios, leerCantidadDeFolios, type LecturaDeCantidad } from './pedir-folios'

/** Cómo terminó un intento: el SII los entregó, dijo que no, o no se pudo hablar con él. */
export type ResultadoDelIntento = 'pedido' | 'rechazado' | 'error'

export interface IntentoDePedido {
  /** ISO. */
  en: string
  resultado: ResultadoDelIntento
  /** El rango que entregó el SII, solo cuando `resultado` es `pedido`. */
  desde: number | null
  hasta: number | null
  /** El motivo, con las palabras del SII, cuando no resultó. */
  mensaje: string | null
}

/** Lo que el servidor dice del pedido automático de un documento (`GET /fiscal/folios/pedido-automatico`). */
export interface PedidoAutomatico {
  tipoDte: number
  activo: boolean
  cantidad: number
  /** 1, 7, 15 o 30. */
  cadaDias: number
  disponibles: number
  /** Cuántos folios de ese documento se usaron en los últimos 30 días. */
  usadosUltimos30Dias: number | null
  /** ISO, o `null` cuando está apagado. */
  proximaRevision: string | null
  detenido: boolean
  fallosSeguidos: number
  ultimoIntento: IntentoDePedido | null
}

/** Lo que se manda al guardar (`PUT /fiscal/folios/pedido-automatico/:tipoDte`). */
export interface CambioDePedidoAutomatico {
  activo: boolean
  cantidad: number
  cadaDias: number
}

/** El tope del servidor: más que esto por vez es un cero de más, no una necesidad. */
export const CANTIDAD_MAXIMA_POR_PEDIDO = 5000
/** Después de esta cantidad de intentos seguidos que no resultan, el servidor se detiene. */
export const FALLOS_ANTES_DE_DETENERSE = 3
/** Los folios vencen a los seis meses de entregados. */
const DIAS_QUE_DURAN_LOS_FOLIOS = 180
/** El consumo que manda el servidor es el de los últimos 30 días. */
const DIAS_DEL_CONSUMO = 30

export const FRECUENCIAS: readonly { cadaDias: number; nombre: string }[] = [
  { cadaDias: 1, nombre: 'Todos los días' },
  { cadaDias: 7, nombre: 'Cada semana' },
  { cadaDias: 15, nombre: 'Cada 15 días' },
  { cadaDias: 30, nombre: 'Cada mes' },
]

/** "Cada semana". Una frecuencia que no está en la lista se dice igual, sin inventar otra. */
export function nombreDeLaFrecuencia(cadaDias: number): string {
  return FRECUENCIAS.find((f) => f.cadaDias === cadaDias)?.nombre ?? `Cada ${cadaDias} días`
}

/**
 * Las opciones del selector. Si el servidor trae una frecuencia que no es de
 * las cuatro, se suma: sin ella el selector mostraría otra y guardar la
 * cambiaría sin que nadie la tocara.
 */
export function opcionesDeFrecuencia(actual: number): { cadaDias: number; nombre: string }[] {
  if (FRECUENCIAS.some((f) => f.cadaDias === actual)) return [...FRECUENCIAS]
  return [...FRECUENCIAS, { cadaDias: actual, nombre: nombreDeLaFrecuencia(actual) }].sort(
    (a, b) => a.cadaDias - b.cadaDias,
  )
}

/** El orden de la lista: la boleta primero, que es la que se acaba. */
const ORDEN_DE_LOS_DOCUMENTOS = [39, 41, 33, 34, 52, 61, 56]

export function ordenarPedidos<T extends { tipoDte: number }>(pedidos: readonly T[]): T[] {
  const lugar = (tipo: number) => {
    const i = ORDEN_DE_LOS_DOCUMENTOS.indexOf(tipo)
    return i === -1 ? ORDEN_DE_LOS_DOCUMENTOS.length : i
  }
  return [...pedidos].sort((a, b) => lugar(a.tipoDte) - lugar(b.tipoDte) || a.tipoDte - b.tipoDte)
}

/** Cómo se nombra el documento dentro de una frase: "folios de boleta". */
const NOMBRE_EN_LA_FRASE: Record<number, string> = {
  39: 'boleta',
  41: 'boleta exenta',
  33: 'factura',
  34: 'factura exenta',
  52: 'guía de despacho',
  61: 'nota de crédito',
  56: 'nota de débito',
}

export function nombreEnLaFrase(tipoDte: number): string {
  return NOMBRE_EN_LA_FRASE[tipoDte] ?? `documento tipo ${tipoDte}`
}

/** "1.000", como se escribe acá. */
function miles(n: number): string {
  return n.toLocaleString('es-CL')
}

/**
 * Lo que escribió el dueño en "Cuántos pedir cada vez". Lo mismo que el pedido
 * a mano (acepta "1.000"), con el tope del servidor.
 */
export function leerCantidadDelPedido(texto: string): LecturaDeCantidad {
  const lectura = leerCantidadDeFolios(texto)
  if (lectura.cantidad !== null && lectura.cantidad > CANTIDAD_MAXIMA_POR_PEDIDO) {
    return { cantidad: null, error: `Son ${miles(CANTIDAD_MAXIMA_POR_PEDIDO)} como máximo cada vez` }
  }
  return lectura
}

/** Lo que está escribiendo el dueño en la fila, antes de guardar. */
export interface FormularioDelPedido {
  activo: boolean
  /** El texto tal cual está en el campo ("1.000"). */
  cantidad: string
  cadaDias: number
}

export function formularioDe(pedido: PedidoAutomatico): FormularioDelPedido {
  return { activo: pedido.activo, cantidad: miles(pedido.cantidad), cadaDias: pedido.cadaDias }
}

/** ¿Cambió algo respecto de lo guardado? "1.000" y "1000" son lo mismo. */
export function hayCambios(pedido: PedidoAutomatico, formulario: FormularioDelPedido): boolean {
  return (
    pedido.activo !== formulario.activo ||
    pedido.cadaDias !== formulario.cadaDias ||
    leerCantidadDelPedido(formulario.cantidad).cantidad !== pedido.cantidad
  )
}

export type LoQueSeGuarda = { cambio: CambioDePedidoAutomatico; error: null } | { cambio: null; error: string }

/**
 * Lo que se manda al guardar, o por qué todavía no.
 *
 * APAGARLO NO SE TRABA POR UN NÚMERO MAL ESCRITO: si está apagando, una
 * cantidad que no se entiende se deja como estaba. El que quiere que el
 * sistema deje de pedir tiene que poder hacerlo siempre.
 */
export function loQueSeGuarda(pedido: PedidoAutomatico, formulario: FormularioDelPedido): LoQueSeGuarda {
  const lectura = leerCantidadDelPedido(formulario.cantidad)
  if (lectura.cantidad === null && formulario.activo) return { cambio: null, error: lectura.error }
  return {
    cambio: {
      activo: formulario.activo,
      cantidad: lectura.cantidad ?? pedido.cantidad,
      cadaDias: formulario.cadaDias,
    },
    error: null,
  }
}

/** Encender pide confirmación; apagar no. */
export function pideConfirmacion(pedido: PedidoAutomatico, formulario: FormularioDelPedido): boolean {
  return !pedido.activo && formulario.activo
}

export const AVISO_AL_ENCENDER =
  'Desde ahora el sistema le va a pedir folios al SII a nombre de tu negocio, sin preguntarte cada vez. ' +
  'Lo que el SII entrega no se puede devolver.'

/**
 * LA FRASE DE LO QUE VA A PASAR, con los valores elegidos. Es la regla del
 * servidor contada en el idioma del mostrador.
 */
export function loQueVaAPasar(eleccion: { tipoDte: number; cantidad: number; cadaDias: number }): string {
  const cuando = nombreDeLaFrecuencia(eleccion.cadaDias)
  const documento = nombreEnLaFrase(eleccion.tipoDte)
  const n = miles(eleccion.cantidad)
  const regla =
    eleccion.cantidad === 1
      ? 'Si no te queda ninguno, le pedimos 1 al SII.'
      : `Si quedan menos de ${n}, le pedimos ${n} al SII.`
  return `${cuando} miramos cuántos folios de ${documento} te quedan. ${regla} Si se están por acabar antes, los pedimos al tiro.`
}

/** Apagado: lo que pasa con ese documento. */
export function textoDeApagado(tipoDte: number): string {
  return `Apagado: los folios de ${nombreEnLaFrase(tipoDte)} se piden a mano.`
}

/** "Quedan 120 folios". */
export function cuantosQuedan(disponibles: number): string {
  if (disponibles <= 0) return 'No quedan folios'
  if (disponibles === 1) return 'Queda 1 folio'
  return `Quedan ${cuantosFolios(disponibles)}`
}

export interface Advertencia {
  /** `alerta` se pierde algo; `suave` va a funcionar, pero peor de lo que podría. */
  tono: 'alerta' | 'suave'
  texto: string
}

export interface Estimacion {
  frase: string
  /** Días que alcanza una tanda, sin redondear. */
  dias: number
  advertencia: Advertencia | null
}

/** Sin ventas medidas no se inventa una estimación: se dice eso. */
export const SIN_CONSUMO_MEDIDO =
  'Todavía no hay ventas de un mes con este documento, así que no podemos calcular para cuántos días te alcanzan.'

function duracion(dias: number): string {
  if (dias < 1) return 'menos de un día'
  if (dias > DIAS_QUE_DURAN_LOS_FOLIOS) return 'más de 6 meses'
  if (dias >= 60) return `unos ${Math.round(dias / 30)} meses`
  const enteros = Math.floor(dias)
  return enteros === 1 ? 'un día' : `unos ${enteros} días`
}

/**
 * PARA CUÁNTO LE ALCANZA CADA TANDA, con lo que vende.
 *
 * `null` cuando no hay consumo medido: un "te alcanzan para siempre" sacado de
 * cero ventas sería inventado. Las dos advertencias:
 *
 * - más de seis meses: los folios vencen y los que sobran se pierden;
 * - menos que el tiempo entre revisiones: cada revisión los va a encontrar
 *   casi agotados y van a salir pedidos urgentes.
 */
export function estimacion(datos: {
  cantidad: number
  cadaDias: number
  usadosUltimos30Dias: number | null | undefined
}): Estimacion | null {
  const usados = datos.usadosUltimos30Dias
  if (usados == null || !Number.isFinite(usados) || usados <= 0) return null
  const dias = (datos.cantidad * DIAS_DEL_CONSUMO) / usados
  const alcanza = datos.cantidad === 1 ? 'te alcanza' : 'te alcanzan'
  const frase = `Con lo que vendes (${miles(usados)} en el último mes), ${cuantosFolios(datos.cantidad)} ${alcanza} para ${duracion(dias)}.`

  let advertencia: Advertencia | null = null
  if (dias > DIAS_QUE_DURAN_LOS_FOLIOS) {
    advertencia = {
      tono: 'alerta',
      texto:
        'Los folios vencen a los 6 meses y con lo que vendes no alcanzas a usar tantos. Los que sobren se pierden: conviene pedir menos cada vez.',
    }
  } else if (dias < datos.cadaDias) {
    advertencia = {
      tono: 'suave',
      texto:
        'Alcanzan para menos que el tiempo entre una revisión y otra: cada revisión va a encontrar pocos y van a salir pedidos urgentes. Conviene pedir más cada vez o revisar más seguido.',
    }
  }
  return { frase, dias, advertencia }
}

// ---------------------------------------------------------------------------
// Las fechas, en hora de Chile
// ---------------------------------------------------------------------------

const ZONA_DE_CHILE = 'America/Santiago'

const FORMATO_DE_CHILE = new Intl.DateTimeFormat('es-CL', {
  timeZone: ZONA_DE_CHILE,
  weekday: 'long',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

interface MomentoEnChile {
  diaDeLaSemana: string
  dia: string
  mes: string
  anio: string
  hora: string
  minuto: string
}

/**
 * Un instante del servidor (ISO en UTC) como lo ve un reloj en Chile. Se pide
 * la zona explícita y no la del navegador: el revisor corre de madrugada, y a
 * esa hora un computador con otra zona mostraría otro día.
 */
function enChile(instante: Date): MomentoEnChile {
  const partes = FORMATO_DE_CHILE.formatToParts(instante)
  const parte = (tipo: Intl.DateTimeFormatPartTypes) => partes.find((p) => p.type === tipo)?.value ?? ''
  return {
    diaDeLaSemana: parte('weekday'),
    dia: parte('day'),
    mes: parte('month'),
    anio: parte('year'),
    hora: parte('hour'),
    minuto: parte('minute'),
  }
}

/** "11-10 a las 00:40", con el año solo si no es este. */
export function cuandoEnChile(iso: string, ahora: Date = new Date()): string {
  const m = enChile(new Date(iso))
  const anio = m.anio !== enChile(ahora).anio ? `-${m.anio}` : ''
  return `${m.dia}-${m.mes}${anio} a las ${m.hora}:${m.minuto}`
}

function diaEnChile(instante: Date): string {
  const m = enChile(instante)
  return `${m.anio}-${m.mes}-${m.dia}`
}

/**
 * "Próxima revisión: domingo 18-10". Hoy y mañana se dicen así. Una revisión
 * atrasada (el servidor todavía no pasa) también es "hoy": es lo que va a
 * pasar, no una fecha que ya fue.
 */
export function textoDeProximaRevision(iso: string | null, ahora: Date = new Date()): string | null {
  if (iso === null) return null
  const instante = new Date(iso)
  if (Number.isNaN(instante.getTime())) return null
  const dia = diaEnChile(instante)
  if (dia <= diaEnChile(ahora)) return 'Próxima revisión: hoy'
  if (dia === diaEnChile(new Date(ahora.getTime() + 24 * 60 * 60 * 1000))) return 'Próxima revisión: mañana'
  const m = enChile(instante)
  return `Próxima revisión: ${m.diaDeLaSemana} ${m.dia}-${m.mes}`
}

// ---------------------------------------------------------------------------
// El estado
// ---------------------------------------------------------------------------

export interface EstadoDelIntento {
  tono: 'ok' | 'error'
  texto: string
  /** Cuándo fue, para el intento que no resultó. */
  detalle: string | null
}

/** Lo que pasó la última vez, o `null` si nunca intentó nada. */
export function estadoDelUltimoIntento(
  intento: IntentoDePedido | null,
  ahora: Date = new Date(),
): EstadoDelIntento | null {
  if (intento === null) return null
  const cuando = cuandoEnChile(intento.en, ahora)
  if (intento.resultado === 'pedido') {
    const rango =
      intento.desde !== null && intento.hasta !== null ? `, del ${miles(intento.desde)} al ${miles(intento.hasta)}` : ''
    return { tono: 'ok', texto: `Último pedido: ${cuando}${rango}.`, detalle: null }
  }
  const motivo =
    intento.mensaje?.trim() ||
    (intento.resultado === 'rechazado'
      ? 'el SII no entregó los folios y no dijo por qué.'
      : 'no pudimos conectarnos con el SII.')
  return { tono: 'error', texto: `No se pudo: ${motivo}`, detalle: `Intento del ${cuando}.` }
}

/**
 * Detenido: qué pasó y qué hacer para que siga. Al que no es administrador no
 * se le pide que guarde, porque no puede: se le dice a quién avisarle.
 */
export function avisoDeDetenido(pedido: PedidoAutomatico, esAdmin = true): string | null {
  if (!pedido.activo || !pedido.detenido) return null
  const veces = Math.max(pedido.fallosSeguidos, FALLOS_ANTES_DE_DETENERSE)
  const queHacer = esAdmin
    ? 'Revisa el motivo, corrígelo y vuelve a guardar para que siga.'
    : 'Avísale a un administrador del negocio para que revise el motivo.'
  // El SII asignó un rango que no quedó cargado: se detiene al primer intento,
  // así que "falló 3 veces" sería falso. Qué hacer con ese rango lo dice el motivo.
  const intento = pedido.ultimoIntento
  if (intento !== null && intento.resultado === 'error' && intento.desde !== null) {
    return `Se detuvo: el SII asignó folios que no quedaron cargados, y ya no va a pedir solo. ${queHacer}`
  }
  return `Se detuvo: falló ${veces} veces seguidas y ya no va a pedir solo. ${queHacer}`
}

/** Falló pero todavía no se detiene: cuántas le quedan. */
export function avisoDeFallos(pedido: PedidoAutomatico, esAdmin = true): string | null {
  if (!pedido.activo || pedido.detenido || pedido.fallosSeguidos <= 0) return null
  const quedan = FALLOS_ANTES_DE_DETENERSE - pedido.fallosSeguidos
  if (quedan <= 0) return null
  const hastaQue = esAdmin ? 'hasta que vuelvas a guardar' : 'hasta que un administrador lo vuelva a guardar'
  return quedan === 1
    ? `Si falla una vez más, se detiene ${hastaQue}.`
    : `Si falla ${quedan} veces más, se detiene ${hastaQue}.`
}

/** El aviso al guardar. */
export function avisoAlGuardar(tipoDte: number, cambio: CambioDePedidoAutomatico): string {
  const documento = nombreEnLaFrase(tipoDte)
  return cambio.activo
    ? `Listo. ${nombreDeLaFrecuencia(cambio.cadaDias)} revisamos tus folios de ${documento}.`
    : `Listo. Los folios de ${documento} se piden a mano.`
}
