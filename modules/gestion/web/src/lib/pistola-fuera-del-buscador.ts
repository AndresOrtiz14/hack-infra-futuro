/**
 * LA PISTOLA SIEMPRE ESCRIBE EN EL BUSCADOR (auditoría del 03-11-2026).
 *
 * La pistola teclea donde esté el cursor. Con el cursor en Descuento, pasar
 * la leche dejó un descuento de $4.290.802.920.501.123 y la cuenta en $0; en
 * "Paga con", un vuelto de cincuenta mil billones. Y después de cada cobro el
 * cursor quedaba en ninguna parte: la primera pasada del cliente siguiente se
 * perdía sin aviso.
 *
 * Lo que distingue a la pistola de una persona es el ritmo: la pistola manda
 * todo el código en pocos milisegundos y termina con Enter; una persona, aun
 * apurada, deja más de 50 ms entre tecla y tecla. Así que, en un campo de la
 * cuenta, cada tecla se retiene un instante: si llega la siguiente muy rápido
 * es la pistola y el código se va al buscador; si no, la tecla se escribe donde
 * estaba el cursor, como siempre. La persona no nota la espera.
 *
 * Esto es la regla pura; quien la usa (Vender) pone el reloj y el teclado.
 */

/**
 * Más que esto entre dos teclas ya es una persona. La pistola manda una tecla
 * cada 1 a 10 ms; una persona rápida, cada 80 o más. 50 deja margen para un
 * equipo lento sin que la espera se note al escribir.
 */
export const PAUSA_DE_LA_PISTOLA_MS = 50

/** Un código de barras de góndola trae 8 o 13 dígitos; los internos, 6 o más. */
export const LARGO_MINIMO_DEL_CODIGO = 6

export interface EstadoDelLector {
  /** Lo retenido, en orden. Vacío si no hay nada en espera. */
  retenido: string
  /** Cuándo llegó la última tecla retenida. */
  ultima: number
}

export const LECTOR_VACIO: EstadoDelLector = { retenido: '', ultima: 0 }

export type QueHacer =
  /** Se guarda la tecla (no se escribe todavía) y se espera la siguiente. */
  | { tipo: 'retener' }
  /** Era una persona: se escribe lo retenido donde estaba el cursor y la tecla sigue su curso. */
  | { tipo: 'soltar'; texto: string }
  /** Era la pistola: el código va al buscador y la tecla (el Enter) no hace nada más. */
  | { tipo: 'al-buscador'; codigo: string }
  /** No hay nada que ver: la tecla sigue su curso. */
  | { tipo: 'pasar' }

/** Lo que una pistola puede mandar como parte de un código. */
export function esTeclaDeCodigo(tecla: string): boolean {
  return tecla.length === 1 && /[0-9A-Za-z]/.test(tecla)
}

/**
 * Qué hacer con una tecla que llega a un campo de la cuenta (no al buscador).
 * `tecla` es `KeyboardEvent.key`.
 */
export function teclaEnUnCampo(
  estado: EstadoDelLector,
  tecla: string,
  ahora: number,
): { estado: EstadoDelLector; hacer: QueHacer } {
  const seguida = estado.retenido !== '' && ahora - estado.ultima <= PAUSA_DE_LA_PISTOLA_MS
  if (esTeclaDeCodigo(tecla)) {
    if (estado.retenido === '' || seguida) {
      return { estado: { retenido: estado.retenido + tecla, ultima: ahora }, hacer: { tipo: 'retener' } }
    }
    // Lo retenido quedó viejo sin que nadie lo soltara: era una persona. Se
    // suelta y esta tecla empieza a esperar de nuevo.
    return { estado: { retenido: tecla, ultima: ahora }, hacer: { tipo: 'soltar', texto: estado.retenido } }
  }
  if (tecla === 'Enter' && seguida && estado.retenido.length >= LARGO_MINIMO_DEL_CODIGO) {
    return { estado: LECTOR_VACIO, hacer: { tipo: 'al-buscador', codigo: estado.retenido } }
  }
  if (estado.retenido !== '') {
    return { estado: LECTOR_VACIO, hacer: { tipo: 'soltar', texto: estado.retenido } }
  }
  return { estado: LECTOR_VACIO, hacer: { tipo: 'pasar' } }
}

/** Pasó la pausa sin otra tecla: lo retenido lo escribió una persona. */
export function vencioLaPausa(estado: EstadoDelLector): { estado: EstadoDelLector; texto: string } {
  return { estado: LECTOR_VACIO, texto: estado.retenido }
}

/**
 * EL CURSOR EN NINGUNA PARTE. Después de cobrar, o al tocar un botón, el foco
 * queda en el botón o en la página y lo que se teclea no va a ningún campo.
 * Una tecla de código ahí se manda al buscador (que la escribe y recibe el
 * Enter de la pistola). No se toca cuando hay una ventana abierta encima: la
 * tecla es de esa ventana.
 */
export function vaAlBuscadorSinCampo(entrada: {
  tecla: string
  conModificador: boolean
  /** El foco está en un campo donde se escribe (input, textarea, select, editable). */
  enUnCampo: boolean
  hayVentanaEncima: boolean
}): boolean {
  return !entrada.conModificador && !entrada.enUnCampo && !entrada.hayVentanaEncima && esTeclaDeCodigo(entrada.tecla)
}
