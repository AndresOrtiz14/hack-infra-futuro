/**
 * LA CAJA QUE SE CERRÓ EN OTRO EQUIPO, ANTES DE COBRAR.
 *
 * El turno es del local: si el dueño cierra la caja en el notebook, la tablet
 * de Vender seguía creyendo que estaba abierta y cobraba sin aviso. Esa plata
 * quedaba fuera del cierre que ya se hizo, y nadie sabía de dónde salía.
 *
 * Antes de cobrar se vuelve a preguntar. Si la pantalla creía que estaba
 * abierta y ya no lo está, se frena ESE cobro una sola vez para decirlo: con la
 * caja cerrada se puede vender igual (ver `AvisoCajaCerrada`), pero sabiéndolo.
 * El segundo toque ya sabe que está cerrada y cobra.
 *
 * Si no se pudo preguntar (sin conexión, servidor viejo) no se frena nada: la
 * venta no puede depender de esta pregunta.
 */
export function seCerroLaCajaAlCobrar(antes: boolean | null | undefined, ahora: boolean | null): boolean {
  return antes === true && ahora === false
}

export const AVISO_CAJA_CERRADA_EN_OTRO_EQUIPO =
  'La caja se cerró en otro equipo: lo que cobres ahora no entra al cuadre. Toca Cobrar de nuevo para vender igual, o abre la caja.'

/**
 * VENDER CON LA CAJA CERRADA SE PREGUNTA, EN EL MISMO VENDER (auditoría del
 * 03-11-2026). La franja amarilla decía que la caja estaba cerrada, pero
 * escanear y cobrar pasaba igual, y esa plata quedaba fuera del cuadre: al
 * abrir después, el faltante no calzaba con nada.
 *
 * Se pregunta UNA vez: "¿La abres con $X?" con un toque, o cobrar sin abrir.
 * Quien dijo que cobra sin abrir no vuelve a ver la pregunta hasta que la caja
 * se abra. No se pregunta en un fiado (no entra plata al cajón), ni donde nunca
 * se abrió la caja (`usaCaja` falso), ni si no se sabe (`null`): ahí decide el
 * servidor, que contesta `CAJA_CERRADA_AL_VENDER` si corresponde.
 */
export function hayQuePreguntarPorLaCajaCerrada(entrada: {
  hayTurno: boolean | null | undefined
  usaCaja: boolean | null
  fiado: boolean
  yaDijoQueCobraSinAbrir: boolean
}): boolean {
  return entrada.hayTurno === false && entrada.usaCaja === true && !entrada.fiado && !entrada.yaDijoQueCobraSinAbrir
}

export const CODIGO_CAJA_CERRADA_AL_VENDER = 'CAJA_CERRADA_AL_VENDER'

/** Con cuánto se propone abrir desde Vender: lo que la caja tiene anotado, o nada. */
export function montoParaAbrirDesdeVender(saldoAnotado: number | null | undefined): number {
  return typeof saldoAnotado === 'number' && saldoAnotado > 0 ? Math.round(saldoAnotado) : 0
}
