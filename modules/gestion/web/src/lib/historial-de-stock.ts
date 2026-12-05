/**
 * CÓMO SE LEE UN RENGLÓN DEL HISTORIAL DE STOCK.
 *
 * El servidor guarda el reconteo (tipo `ajuste`) con la diferencia SIN signo y
 * lo que quedó: recontar de 123 a 20 se guarda como "103, quedó 20". La pantalla
 * pintaba verde y "+" todo lo que no fuera `salida`, así que esa baja se leía
 * como una entrada de 103. Y "Salió" se guarda con el mismo motivo que un
 * reconteo, así que los dos se llamaban "Ajuste manual".
 *
 * LAS MISMAS PALABRAS DE LOS BOTONES. La fila dice "Llegó mercadería",
 * "Recontar" y "Merma", y el historial tiene que decir lo mismo para que se
 * reconozca lo que uno anotó: "Llegó mercadería", "Recontado" y "Merma".
 */

/**
 * DE A TRAMOS (revisión del 28-11-2026, #118). El historial venía entero: un
 * producto que se vende todo el día junta miles de movimientos en un año. Se
 * piden de a cien, del más reciente hacia atrás, y "Ver más antiguos" trae el
 * tramo siguiente.
 */
export const MOVIMIENTOS_POR_TRAMO = 100

/**
 * Los tramos juntos, sin repetir: si entró un movimiento nuevo mientras se
 * miraba, el tramo siguiente trae otra vez el último del anterior.
 */
export function juntarTramos<M extends { id: string }>(antes: readonly M[], nuevo: readonly M[]): M[] {
  const vistos = new Set(antes.map((m) => m.id))
  return [...antes, ...nuevo.filter((m) => !vistos.has(m.id))]
}

/**
 * Si puede haber más atrás: el tramo vino lleno. Un servidor de antes manda
 * todo de una (más que un tramo), y ahí no hay nada más que pedir.
 */
export function hayMasAtras(recibidosEnElTramo: number): boolean {
  return recibidosEnElTramo === MOVIMIENTOS_POR_TRAMO
}

/** Motivos del kardex en el idioma del mostrador. */
export const MOTIVOS_DE_STOCK: Record<string, string> = {
  venta: 'Venta',
  anulacion_venta: 'Anulación de venta',
  compra: 'Llegó mercadería',
  anulacion_compra: 'Compra anulada',
  ajuste_manual: 'Ajuste manual',
  reposicion: 'Reposición',
  remito: 'Guía de despacho',
  anulacion_remito: 'Anulación de guía',
  inicial: 'Carga inicial',
  merma: 'Merma',
  produccion: 'Producción',
  receta: 'Insumos de receta',
  conteo: 'Conteo de inventario',
  devolucion_compra: 'Devuelto al proveedor',
  // Al juntar el six-pack cargado aparte con la lata: su stock pasó, convertido.
  presentacion: 'Juntado con otro producto',
}

export interface MovimientoParaLeer {
  tipo: string
  motivo: string
  cantidad: number
  cantidadResultante: number
}

export interface LecturaDelMovimiento {
  titulo: string
  /** '' cuando no se puede saber si subió o bajó: mejor sin signo que con uno falso. */
  signo: '+' | '−' | ''
  tono: 'ok' | 'error' | 'neutro'
}

/** Hacia dónde fue un reconteo, mirando lo que había justo antes. */
function sentidoDelReconteo(
  m: MovimientoParaLeer,
  anterior: MovimientoParaLeer | undefined,
): 'sube' | 'baja' | null {
  if (anterior === undefined) {
    // Sin nada antes, el stock no pudo estar bajo cero (eso solo lo deja una
    // venta): si restándole la diferencia quedaría negativo, antes había más.
    return m.cantidadResultante - m.cantidad < 0 ? 'baja' : null
  }
  // Con algo antes, manda lo que había. Ojo: la venta sí deja el stock en
  // negativo, así que recontar de -5 a 3 ("8, quedó 3") es una subida.
  const cerca = (a: number, b: number) => Math.abs(a - b) < 1e-9
  if (cerca(anterior.cantidadResultante, m.cantidadResultante + m.cantidad)) return 'baja'
  if (cerca(anterior.cantidadResultante, m.cantidadResultante - m.cantidad)) return 'sube'
  // No calza (en "Todos los locales" lo anterior puede ser de otro local).
  return null
}

/**
 * `anterior` es el movimiento inmediatamente previo en el tiempo (el que viene
 * después en la lista, que llega de la más nueva a la más vieja).
 */
export function lecturaDelMovimiento(
  m: MovimientoParaLeer,
  anterior?: MovimientoParaLeer,
): LecturaDelMovimiento {
  const motivo = MOTIVOS_DE_STOCK[m.motivo] ?? m.motivo
  if (m.tipo === 'ajuste') {
    const sentido = sentidoDelReconteo(m, anterior)
    return {
      titulo: m.motivo === 'ajuste_manual' ? 'Recontado' : m.motivo === 'conteo' ? 'Conteo' : motivo,
      signo: sentido === 'baja' ? '−' : sentido === 'sube' ? '+' : '',
      tono: sentido === 'baja' ? 'error' : sentido === 'sube' ? 'ok' : 'neutro',
    }
  }
  if (m.tipo === 'salida') {
    /*
     * "Salió" y "Se perdió" se juntaron en un solo botón, "Merma". Sin el
     * módulo de merma, la merma se sigue guardando como la salida a mano de
     * antes (ver `comoSeAnotaLaMerma`), así que el servidor no distingue una
     * salida vieja de una merma nueva: las dos se leen "Merma", que es lo que
     * eran (algo que salió del estante sin venderse).
     */
    return {
      titulo: m.motivo === 'ajuste_manual' ? 'Merma' : motivo,
      signo: '−',
      tono: 'error',
    }
  }
  return {
    titulo: m.motivo === 'ajuste_manual' ? 'Entrada a mano' : motivo,
    signo: '+',
    tono: 'ok',
  }
}
