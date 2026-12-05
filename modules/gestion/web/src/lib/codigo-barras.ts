/**
 * ¿Lo que hay en el buscador es un código que leyó la pistola, o un texto que
 * tipeó el cajero?
 *
 * Existe para NO poner el código como nombre del producto. Un "7801234567890"
 * de nombre no le dice nada a nadie: ni en el ticket que se lleva el cliente,
 * ni en la lista de lo que más se vende, ni cuando el dueño busca el producto
 * seis meses después. Lo que el cajero va a tipear es "Coca Cola 1.5L".
 *
 * Al revés vale igual: si buscó "queso" y no apareció nada, eso SÍ es el nombre
 * y no un código, y pedirle que lo escriba de nuevo sería trabajo al pedo.
 *
 * SEIS dígitos y no trece, que es el largo del EAN-13: conviven el EAN-13 de
 * fábrica, el EAN-8 de los productos chicos y los códigos internos que el
 * propio comerciante se inventa para la fruta, el pan o lo que fracciona.
 * Exigir trece dejaría a esos tres afuera.
 */
export function esCodigoDeBarras(texto: string): boolean {
  return /^\d{6,}$/.test(texto.trim())
}

/**
 * LAS FORMAS EN QUE LLEGA EL MISMO CÓDIGO. El UPC-A de 12 dígitos (lo que traen
 * los productos importados de EE.UU.) es el mismo que su EAN-13 con un cero
 * adelante, y el lector manda uno u otro según cómo esté configurado. Si el
 * producto se cargó con uno y la pistola leyó el otro, el mostrador decía que
 * no existía y el cajero lo cargaba de nuevo: dos fichas para lo mismo.
 *
 * Devuelve el código como venga más su gemelo, en minúscula; lo demás queda
 * como está.
 */
export function formasDelCodigo(codigo: string): string[] {
  const c = codigo.trim().toLowerCase()
  if (/^\d{12}$/.test(c)) return [c, `0${c}`]
  if (/^0\d{12}$/.test(c)) return [c, c.slice(1)]
  return [c]
}
