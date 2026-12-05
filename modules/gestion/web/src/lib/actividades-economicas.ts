/**
 * LOS CÓDIGOS DE ACTIVIDAD ECONÓMICA ESCRITOS EN UN SOLO CAMPO.
 *
 * La ayuda dice que si tiene más de uno los separe con coma. Antes el campo se
 * releía en cada tecla: la coma recién escrita se borraba y el segundo código
 * quedaba pegado al primero ("471100472101"), un número que iba a las facturas.
 * Ahora el texto se deja tal cual lo escribe y los códigos se sacan de ahí:
 * separa la coma, el punto y coma o el espacio.
 */
export function leerActividades(texto: string): number[] {
  return texto
    .split(/[\s,;]+/)
    .filter((parte) => /^\d+$/.test(parte))
    .map((parte) => Number(parte))
}

/** Cómo se muestran los códigos ya guardados, para seguir editándolos. */
export function textoDeActividades(codigos: readonly number[]): string {
  return codigos.join(', ')
}
