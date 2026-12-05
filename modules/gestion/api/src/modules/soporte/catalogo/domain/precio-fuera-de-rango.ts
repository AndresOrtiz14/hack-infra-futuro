/**
 * UN PRECIO QUE NO CALZA SE PREGUNTA ANTES DE GUARDARLO (auditoría del 03-11-2026).
 *
 * El campo del precio aceptaba cualquier cosa. En la prueba, el pan amasado
 * por kilo se guardó a $22.900 en vez de $2.290 (un cero de más) y después a
 * $229.002.290, porque lo escrito se pegó al precio viejo: las dos veces con
 * Enter y sin una sola pregunta. El cajero cobra lo que dice la ficha, así que
 * el error lo paga el vecino o la caja.
 *
 * No se prohíbe nada: un precio puede subir mucho de verdad. Se pide que lo
 * confirme quien lo escribe (`confirmarPrecio`), con los dos números a la vista.
 *
 * El front tiene la MISMA regla en `src/lib/precio-fuera-de-rango.ts` para
 * preguntar antes de mandar; esta es la red para el que llega sin preguntar.
 */

export type MotivoPrecioFueraDeRango = 'mucho-mas-que-antes' | 'mucho-menos-que-antes' | 'margen-muy-alto';

/** Más de 3 veces el precio de antes (o menos de un tercio) se pregunta. */
export const VECES_DEL_PRECIO_ANTERIOR = 3;

/** Un margen sobre el costo de más de 300 % casi siempre es un cero de más. */
export const MARGEN_MAXIMO_SIN_PREGUNTAR = 300;

export function precioFueraDeRango(entrada: {
  precioNuevo: number;
  /** El que tenía la ficha. `null` o 0 en un producto nuevo o sin precio. */
  precioAnterior: number | null;
  costo: number | null;
  /** Exento: no se le descuenta IVA al calcular el margen. */
  exento: boolean;
}): MotivoPrecioFueraDeRango | null {
  const { precioNuevo, precioAnterior, costo, exento } = entrada;
  if (precioNuevo <= 0 || precioNuevo === precioAnterior) return null;
  if (precioAnterior !== null && precioAnterior > 0) {
    if (precioNuevo > precioAnterior * VECES_DEL_PRECIO_ANTERIOR) return 'mucho-mas-que-antes';
    if (precioNuevo * VECES_DEL_PRECIO_ANTERIOR < precioAnterior) return 'mucho-menos-que-antes';
  }
  if (costo !== null && costo > 0) {
    // La misma cuenta del margen que usan las pantallas y las recetas: sobre el
    // precio sin IVA, que es lo que queda en el negocio.
    const neto = exento ? precioNuevo : Math.round(precioNuevo / 1.19);
    const margen = ((neto - costo) / costo) * 100;
    if (margen > MARGEN_MAXIMO_SIN_PREGUNTAR) return 'margen-muy-alto';
  }
  return null;
}
