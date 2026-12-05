/**
 * CÓMO SE DIBUJA EL MENÚ LATERAL: las reglas que no son la lista de ítems
 * (esa vive en `lib/menu`) sino cómo se comporta la columna.
 */

/**
 * ¿El grupo muestra sus ítems?
 *
 * Plegado, no. Pero en el menú ANGOSTO (solo iconos) no hay títulos que tocar
 * para desplegar: un grupo plegado quedaba reducido a una rayita y sus
 * pantallas no se podían abrir desde el menú. Angosto, se ven todos los iconos.
 */
export function muestraLosItems(grupo: { plegado: boolean; angosto: boolean }): boolean {
  return grupo.angosto || !grupo.plegado
}

/**
 * ¿Queda menú escondido arriba o abajo del borde?
 *
 * El menú no muestra barra de scroll: con los módulos de un rubro completo y
 * varios grupos abiertos puede no caber, y lo que avisa que sigue es un "Ver
 * más" al pie (y un desvanecido arriba, cuando ya se bajó).
 *
 * Lo que queda escondido tiene que ser más que el relleno del final: con la
 * última pantalla del menú abierta, sobraban los 12 px del margen de abajo, y
 * el "Ver más" se ponía encima justo de esa pantalla, sin nada más que ver.
 */
export const RELLENO_QUE_NO_ES_CONTENIDO = 16

export function bordesConMas(medidas: {
  scrollTop: number
  scrollHeight: number
  clientHeight: number
}): { arriba: boolean; abajo: boolean } {
  const escondidoAbajo = medidas.scrollHeight - medidas.clientHeight - medidas.scrollTop
  return {
    arriba: medidas.scrollTop > RELLENO_QUE_NO_ES_CONTENIDO,
    abajo: escondidoAbajo > RELLENO_QUE_NO_ES_CONTENIDO,
  }
}
