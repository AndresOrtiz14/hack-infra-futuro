/**
 * LAS CLAVES DE MÓDULO Y LOS RUBROS DE ANTES DEL 24-10-2026, EN UN SOLO LUGAR.
 *
 * Ese día el catálogo pasó de 30 módulos a los siete grupos del día, y los
 * rubros de siete a cuatro (decisión del dueño). Es la misma tabla que el
 * servidor tiene en `catalogo-modulos.ts` y `rubro.vo.ts`, del lado del
 * navegador: mientras dura un despliegue, el front nuevo puede hablar con un
 * servidor de antes, y ese le manda las claves viejas. Traducidas acá, el menú
 * y los permisos no se enteran.
 */

/** Las que se juntaron con otra: quien tenía la pieza, tiene el módulo junto. */
export const CLAVES_QUE_SE_JUNTARON: Readonly<Record<string, string>> = {
  notas_debito: 'notas_credito',
  rutas: 'pedidos',
  dashboard_avanzado: 'reportes',
  merma: 'inventario',
  precio_dia: 'inventario',
}

/** Las que salieron sin juntarse con nada. Ninguna se miraba por persona. */
export const CLAVES_QUE_SALIERON: readonly string[] = [
  'caja_completa',
  'fraccionamiento',
  'venta_por_pack',
  'restriccion_alcohol',
]

/** Las claves de hoy, sin las que salieron y sin repetir, en el orden en que llegaron. */
export function traducirClavesModulo(claves: readonly string[]): string[] {
  const deHoy = claves
    .filter((clave) => !CLAVES_QUE_SALIERON.includes(clave))
    .map((clave) => CLAVES_QUE_SE_JUNTARON[clave] ?? clave)
  return [...new Set(deHoy)]
}

/** Los rubros que se juntaron, y a cuál pasaron. */
export const RUBROS_QUE_SE_JUNTARON: Readonly<Record<string, string>> = {
  generico: 'almacen',
  verduleria: 'almacen',
  bodega: 'distribuidora',
}

export function rubroDeHoy(rubro: string): string {
  return RUBROS_QUE_SE_JUNTARON[rubro] ?? rubro
}

/**
 * La configuración como la espera el front de hoy, venga del servidor que
 * venga: las claves y el rubro traducidos, y la caja con banco leída del módulo
 * "Caja completa" cuando el servidor todavía no conoce el ajuste.
 */
export function configuracionDeHoy<
  C extends { rubro: string; modulosActivos?: string[]; cajaConBanco?: boolean },
>(config: C): C {
  const modulosActivos = config.modulosActivos
  return {
    ...config,
    rubro: rubroDeHoy(config.rubro),
    modulosActivos: modulosActivos === undefined ? undefined : traducirClavesModulo(modulosActivos),
    cajaConBanco: config.cajaConBanco ?? (modulosActivos ?? []).includes('caja_completa'),
  }
}
