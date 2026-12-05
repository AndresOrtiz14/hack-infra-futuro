/**
 * LAS PLANILLAS GRATIS DE /herramientas (24-11-2026): el cuadre de caja, el
 * inventario y el cuaderno de fiados, en Excel, para el que todavía no
 * compra un sistema y busca "cuadre de caja diario en excel gratis".
 *
 * Esta lista es lo liviano: dónde se baja cada una y cómo se llaman sus
 * hojas, que es lo que necesita la página. El Excel mismo lo arma
 * `planillas-en-excel.ts` en el build (ver `vite.config.ts`), y queda en
 * `dist/herramientas/`: un archivo de verdad, con su dirección, que se baja
 * sin registrarse y sin que corra nada en el navegador.
 *
 * Sin nada del navegador ni de Node: la importan la página, la
 * configuración de Vite y las pruebas.
 */

export type CodigoDePlanilla = 'cuadre-de-caja' | 'inventario' | 'fiado'

export interface PlanillaGratis {
  /** Su página, la de la tabla de `servidor/metadatos.js`. */
  pagina: string
  /** Dónde se baja. Va dentro de `/herramientas/`, al lado de su página. */
  archivo: string
  /** Las hojas, en el orden en que se ven al abrirla. La primera es la que se abre. */
  hojas: readonly string[]
}

export const PLANILLAS_GRATIS: Record<CodigoDePlanilla, PlanillaGratis> = {
  'cuadre-de-caja': {
    pagina: '/herramientas/cuadre-de-caja-diario',
    archivo: '/herramientas/cuadre-de-caja-diario.xlsx',
    hojas: ['Cuadre del día', 'El mes'],
  },
  inventario: {
    pagina: '/herramientas/inventario-en-excel',
    archivo: '/herramientas/inventario-del-negocio.xlsx',
    hojas: ['Productos', 'Movimientos', 'Conteo'],
  },
  fiado: {
    pagina: '/herramientas/cuaderno-de-fiados',
    archivo: '/herramientas/cuaderno-de-fiados.xlsx',
    hojas: ['Para imprimir', 'Clientes', 'Movimientos'],
  },
}

/**
 * CUÁNTO CABE EN CADA UNA sin copiar renglones: lo dice la página, y la
 * planilla viene con las fórmulas puestas hasta ahí. Un almacén de barrio
 * anda entre 300 y 1.500 productos.
 */
export const RENGLONES_DE_PRODUCTOS = 1500
export const RENGLONES_DE_MOVIMIENTOS = 3000
export const RENGLONES_DE_CLIENTES = 500
export const RENGLONES_DE_FIADOS = 3000
/** Las líneas de la hoja de fiado para imprimir: con 21 puntos de alto caben en una hoja carta o A4. */
export const LINEAS_PARA_IMPRIMIR = 28

/** La planilla de una página de /herramientas, si tiene. */
export function planillaDeLaPagina(ruta: string): PlanillaGratis | undefined {
  return Object.values(PLANILLAS_GRATIS).find((p) => p.pagina === ruta)
}

/** El nombre con que queda en la carpeta de descargas: lo último de la dirección. */
export function nombreDelArchivo(planilla: PlanillaGratis): string {
  return planilla.archivo.slice(planilla.archivo.lastIndexOf('/') + 1)
}
