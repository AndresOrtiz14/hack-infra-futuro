/**
 * Validación de códigos EAN-8 / EAN-13 (checksum estándar GS1). Solo los
 * códigos válidos entran a la base compartida: los códigos internos de cada
 * negocio ("CRISTAL1L") no deben contaminarla.
 *
 * El UPC-A de 12 dígitos (lo que traen muchos productos importados de EE.UU.)
 * es el MISMO código que su EAN-13 con un cero adelante: el lector a veces
 * manda uno y a veces el otro. Por eso se acepta y se guarda siempre en su
 * forma de 13 (`normalizarEan`), para que los dos encuentren el mismo producto.
 */
export function esEanValido(codigo: string): boolean {
  const normal = normalizarEan(codigo);
  if (!/^\d{8}$|^\d{13}$/.test(normal)) {
    return false;
  }
  const digitos = normal.split('').map(Number);
  const verificador = digitos.pop() as number;
  let suma = 0;
  digitos.reverse().forEach((n, i) => {
    suma += n * (i % 2 === 0 ? 3 : 1);
  });
  return (10 - (suma % 10)) % 10 === verificador;
}

/**
 * El código en su forma de comparar y guardar: sin espacios, y el UPC-A de 12
 * dígitos como su EAN-13 ("0" + los 12). Lo demás queda igual.
 */
export function normalizarEan(codigo: string): string {
  const limpio = codigo.trim();
  return /^\d{12}$/.test(limpio) ? `0${limpio}` : limpio;
}

/**
 * ¿Es un código de USO INTERNO? GS1 reserva prefijos para lo que cada negocio
 * imprime para sí: la etiqueta de la balanza (con el peso o el precio adentro),
 * los productos hechos en el local, los cupones. Empiezan con 2 en el EAN-13
 * (y 02 y 04, que son los UPC de circulación restringida con su cero
 * adelante), y con 0 o 2 en el EAN-8.
 *
 * El mismo código significa una cosa distinta en cada negocio: el
 * "2000123004501" del jamón de un almacén es otra cosa en el de al lado. Si se
 * subiera al diccionario compartido, el primero que lo registrara le pondría
 * nombre para todos.
 */
export function esDeUsoInterno(codigo: string): boolean {
  const normal = normalizarEan(codigo);
  if (/^\d{13}$/.test(normal)) {
    return normal.startsWith('2') || normal.startsWith('02') || normal.startsWith('04');
  }
  if (/^\d{8}$/.test(normal)) {
    return normal.startsWith('0') || normal.startsWith('2');
  }
  return false;
}
