/**
 * CÓMO VIENE ESCRITO UN ARTÍCULO EN LA FACTURA DEL PROVEEDOR.
 *
 * El proveedor factura "QUESO GAUDA LAMINADO X 1KG" y en el catálogo el
 * producto se llama "Queso". Emparejarlos es un trabajo manual que se rehace en
 * cada factura, y para que el sistema pueda recordarlo hay que poder reconocer
 * el mismo texto la vez siguiente.
 *
 * QUÉ SE NORMALIZA Y POR QUÉ: el mismo artículo llega escrito distinto según
 * quién tipeó la factura. "Queso Gauda 1kg", "QUESO GAUDA  1KG" y
 * " queso gauda 1kg " son el mismo renglón, y sin emparejar mayúsculas ni
 * colapsar los espacios de más no se reconocerían nunca.
 *
 * QUÉ NO SE TOCA: los acentos, la puntuación y los números quedan como están.
 * "Aceite 900" y "Aceite 500" son productos distintos, y limpiar de más
 * convertiría dos artículos en uno.
 *
 * No se reusa el value object de código de barras: ese rechaza espacios
 * internos y corta en 20 caracteres, y acá lo normal es una frase.
 */
export function normalizarTextoDeFactura(texto: string): string {
  return texto.trim().replace(/\s+/g, ' ').toUpperCase().slice(0, 255);
}
