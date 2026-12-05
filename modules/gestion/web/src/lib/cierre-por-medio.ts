/**
 * EL PASO A PASO DEL CIERRE POR MEDIO (C2 del cierre de caja).
 *
 * Toda la lógica del asistente vive acá, sin React, para poder probarla:
 * qué pasos se muestran (solo los medios con movimiento), cómo se avanza y
 * se vuelve, qué se declaró en cada uno, y qué se manda al servidor RECIÉN al
 * confirmar. Antes de confirmar no se manda nada: si el cajero cierra el
 * navegador en el paso 2, el turno sigue abierto y no hay líneas grabadas
 * (C2-CA2).
 *
 * El servidor calcula lo esperado; acá solo se compara contra lo declarado
 * para mostrar el veredicto en vivo. Lo que se graba lo calcula de nuevo el
 * servidor con la misma cuenta.
 */

import type { DeclaradoPorMedio, MedioDeCierre } from '../api/caja'

/** Lo que el arqueo dice de cada medio: es la entrada del paso a paso. */
export interface LineaEsperada {
  medio: MedioDeCierre
  /**
   * `null` cuando el servidor lo esconde (quien cierra no es administrador:
   * cuenta a ciegas). Los pasos salen igual de `cantidadDeCobros`.
   */
  esperado: number | null
  cantidadDeCobros: number
}

/** Un paso del asistente. El efectivo va siempre; los otros solo si hubo. */
export type PasoDeCierre = 'efectivo' | 'tarjeta' | 'transferencia' | 'cheque'

/**
 * Textos de cada medio, en el lenguaje del mostrador. En singular y con
 * mayúscula, como en todas las pantallas (Efectivo, Débito, Crédito,
 * Transferencia, Cheque). La tarjeta va junta porque se cuadra contra un solo
 * voucher, el de la máquina de tarjetas.
 */
export const ETIQUETA_DE_MEDIO: Record<PasoDeCierre, string> = {
  efectivo: 'Efectivo',
  tarjeta: 'Tarjeta',
  transferencia: 'Transferencia',
  cheque: 'Cheque',
}

/**
 * Qué pasos tiene este cierre. Solo los medios que tuvieron movimiento en el
 * turno, en orden fijo. Un turno solo de efectivo cierra en una sola
 * pantalla, como siempre.
 */
export function pasosDelCierre(lineas: LineaEsperada[]): PasoDeCierre[] {
  const orden: PasoDeCierre[] = ['efectivo', 'tarjeta', 'transferencia', 'cheque']
  return orden.filter((medio) => {
    if (medio === 'efectivo') return true
    const linea = lineas.find((l) => l.medio === medio)
    return linea !== undefined && ((linea.esperado ?? 0) > 0 || linea.cantidadDeCobros > 0)
  })
}

export interface EstadoDelCierre {
  pasos: PasoDeCierre[]
  /** Índice del paso en pantalla. */
  indice: number
  /**
   * Lo declarado por medio, tal como lo tipeó el cajero (texto, para no
   * pelear con el input). Vacío = todavía no declaró. El efectivo no va acá:
   * lo maneja el conteo de billetes de siempre.
   */
  declarado: Partial<Record<Exclude<PasoDeCierre, 'efectivo'>, string>>
}

export function estadoInicial(lineas: LineaEsperada[]): EstadoDelCierre {
  const pasos = pasosDelCierre(lineas)
  const declarado: EstadoDelCierre['declarado'] = {}
  // Las transferencias vienen prellenadas con lo esperado: lo normal es que
  // cuadren y el cajero solo confirme cotejando los comprobantes.
  const transferencia = lineas.find((l) => l.medio === 'transferencia')
  if (pasos.includes('transferencia') && transferencia && transferencia.esperado !== null) declarado.transferencia = String(transferencia.esperado)
  const cheque = lineas.find((l) => l.medio === 'cheque')
  if (pasos.includes('cheque') && cheque && cheque.esperado !== null) declarado.cheque = String(cheque.esperado)
  return { pasos, indice: 0, declarado }
}

export function pasoActual(estado: EstadoDelCierre): PasoDeCierre {
  return estado.pasos[estado.indice]
}

export function esElUltimoPaso(estado: EstadoDelCierre): boolean {
  return estado.indice >= estado.pasos.length - 1
}

export function avanzar(estado: EstadoDelCierre): EstadoDelCierre {
  if (esElUltimoPaso(estado)) return estado
  return { ...estado, indice: estado.indice + 1 }
}

export function volver(estado: EstadoDelCierre): EstadoDelCierre {
  if (estado.indice === 0) return estado
  return { ...estado, indice: estado.indice - 1 }
}

export function declarar(
  estado: EstadoDelCierre,
  medio: Exclude<PasoDeCierre, 'efectivo'>,
  texto: string,
): EstadoDelCierre {
  return { ...estado, declarado: { ...estado.declarado, [medio]: texto } }
}

/** El número declarado para un medio, o null si no se declaró (vacío o inválido). */
export function montoDeclarado(estado: EstadoDelCierre, medio: Exclude<PasoDeCierre, 'efectivo'>): number | null {
  const texto = estado.declarado[medio]
  if (texto === undefined || texto.trim() === '') return null
  const n = Number(texto)
  return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : null
}

/**
 * El veredicto en vivo de un medio: null si no se declaró; si no, declarado −
 * esperado (0 cuadró, negativo faltó, positivo sobró).
 */
export function veredicto(esperado: number, declarado: number | null): number | null {
  return declarado === null ? null : declarado - esperado
}

/**
 * El veredicto en palabras, como se muestra y se imprime: "cuadró", "faltó
 * $X", "sobró $X", las mismas palabras en todo el sistema. En minúscula porque
 * casi siempre va después de otra cosa ("Tarjeta: faltó $5.000").
 */
export function veredictoEnPalabras(diferencia: number | null, formatear: (n: number) => string): string {
  if (diferencia === null) return 'sin declarar'
  if (diferencia === 0) return 'cuadró'
  return diferencia < 0 ? `faltó ${formatear(-diferencia)}` : `sobró ${formatear(diferencia)}`
}

/**
 * UNA LÍNEA DEL CUADRE YA GRABADO, en palabras: "$45.005 → $45.005 (cuadró)".
 * Si al cerrar no se anotó nada para ese medio (la caja simple no pregunta
 * por las transferencias), se muestra lo del sistema sin veredicto, en vez de
 * "sin declarar (sin declarar)".
 */
export function cuadreDeLinea(
  l: { esperado: number; declarado: number | null; descuadre: number | null },
  formatear: (n: number) => string,
): string {
  if (l.declarado === null) return `${formatear(l.esperado)}, sin comparar`
  return `${formatear(l.esperado)} → ${formatear(l.declarado)} (${veredictoEnPalabras(l.descuadre, formatear)})`
}

/**
 * ¿Se puede avanzar desde el paso actual? El efectivo exige contado; la
 * tarjeta exige un número (aunque sea 0: se cierra igual y queda marcado sin
 * voucher); las transferencias vienen prellenadas.
 */
export function puedeAvanzar(estado: EstadoDelCierre, contado: number | null): boolean {
  const paso = pasoActual(estado)
  if (paso === 'efectivo') return contado !== null
  return montoDeclarado(estado, paso) !== null
}

/**
 * LO QUE SE MANDA AL SERVIDOR, y solo al confirmar. Los medios que no están
 * en los pasos no van; un medio en los pasos sin número tampoco (queda
 * "sin declarar", no en cero).
 */
export function armarDeclarados(estado: EstadoDelCierre): DeclaradoPorMedio[] {
  const declarados: DeclaradoPorMedio[] = []
  for (const paso of estado.pasos) {
    if (paso === 'efectivo') continue
    const monto = montoDeclarado(estado, paso)
    if (monto !== null) declarados.push({ medio: paso, monto })
  }
  return declarados
}

/** El resumen de los veredictos antes de confirmar, un renglón por medio. */
export function resumenDeVeredictos(
  estado: EstadoDelCierre,
  lineas: LineaEsperada[],
  contado: number | null,
): Array<{ medio: PasoDeCierre; esperado: number; declarado: number | null; diferencia: number | null }> {
  return estado.pasos.map((medio) => {
    const esperado = lineas.find((l) => l.medio === medio)?.esperado ?? 0
    const declarado = medio === 'efectivo' ? contado : montoDeclarado(estado, medio)
    return { medio, esperado, declarado, diferencia: veredicto(esperado, declarado) }
  })
}
