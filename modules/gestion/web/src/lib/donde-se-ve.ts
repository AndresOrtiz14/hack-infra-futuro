/**
 * DÓNDE SE VE UN MÓDULO, O NADA.
 *
 * El servidor manda `null` para los módulos que son una pantalla del menú, y la
 * lista preguntaba solo por `undefined` y por el texto vacío: debajo de cada uno
 * quedaba una etiqueta gris sin nada adentro, que parecía un error de carga.
 */
export function dondeSeVe(valor: string | null | undefined): string | null {
  const texto = (valor ?? '').trim()
  return texto === '' ? null : texto
}
