/**
 * Lo que el mostrador ofrece en tablet y celular, donde no hay teclado ni el
 * hueco de abajo de la pantalla grande.
 */

/**
 * CUÁNTAS VENTAS DE HOY SE MUESTRAN EN EL VISTAZO.
 *
 * En tablet y celular, solo la última: es la del "¿me lo reimprime?", y va
 * debajo de la cuenta, donde no hay espacio para más.
 *
 * En pantalla grande son cuatro, PERO NO SIEMPRE: el vistazo va abajo del
 * mostrador y no se achica, así que en un notebook bajo, o con letra muy
 * grande, se comía el alto de la grilla y no se veía ningún producto entero.
 * Por eso se mide el alto de la pantalla EN LETRAS (rem) y no en píxeles: con
 * letra muy grande, 900 píxeles son tan pocos como 720 con letra normal.
 *
 * Los cortes: bajo 45 letras de alto (unos 720 px con letra normal) queda una
 * venta, y bajo 51 (unos 820 px, la misma medida con la que la grilla achica
 * sus azulejos) quedan dos.
 */
export function cuantasUltimasVentas(compacto: boolean, altoEnLetras?: number): number {
  if (compacto) return 1
  if (altoEnLetras === undefined) return 4
  if (altoEnLetras < 45) return 1
  if (altoEnLetras < 51) return 2
  return 4
}

/**
 * El alto de la ventana medido en letras (rem): el alto en píxeles dividido por
 * el tamaño de letra de la página, que es lo que cambia el ajuste de letra.
 * Vive acá, al lado de quien lo usa, y devuelve `undefined` fuera del navegador.
 */
export function altoDeLaPantallaEnLetras(): number | undefined {
  if (typeof window === 'undefined' || typeof document === 'undefined') return undefined
  const raiz = parseFloat(getComputedStyle(document.documentElement).fontSize)
  if (!Number.isFinite(raiz) || raiz <= 0) return undefined
  return window.innerHeight / raiz
}

/**
 * ¿Se ofrece vender lo escrito aunque no esté en el catálogo?
 *
 * Antes solo servía apretar Enter y nada lo decía: en la tablet no hay Enter a
 * mano. Se ofrece cuando hay algo escrito, no apareció nada y el catálogo sí se
 * cargó (sin conexión no se sabe si existe, y ofrecerlo lo duplicaría).
 *
 * La etiqueta de la balanza tampoco: no se encuentra por nombre ni por código,
 * pero trae el producto y el peso adentro, y el Enter la resuelve. Decir "No
 * está en el catálogo" ahí es falso, y venderla suelta se salta el stock.
 */
export function ofrecerVenderSinCodigo(opts: {
  escrito: string
  coincidencias: number
  sinConexion: boolean
  esEtiquetaDeBalanza?: boolean
}): boolean {
  return opts.escrito.trim() !== '' && opts.coincidencias === 0 && !opts.sinConexion && !opts.esEtiquetaDeBalanza
}
