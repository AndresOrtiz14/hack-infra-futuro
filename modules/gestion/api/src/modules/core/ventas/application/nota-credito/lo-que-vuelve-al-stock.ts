import type { LineaVenta } from '../../domain/entities/linea-venta.entity';
import type { LoQueVuelveAlStock } from '../../domain/events/nota-credito-emitida.event';

/**
 * CUÁNTO DE CADA RENGLÓN DE LA NOTA PUEDE VOLVER AL STOCK (29-11-2026).
 *
 * La nota metía al stock lo que dijeran sus renglones, sin mirar lo vendido:
 * una nota de 100 latas sobre una venta de 6 subía 100 latas. El tope de plata
 * no lo frenaba si las latas eran baratas. Ahora, por producto, vuelve a lo más
 * lo que se vendió en la venta menos lo que ya devolvieron las otras notas
 * vigentes, repartido entre los renglones de la nota en su orden.
 *
 * Los renglones sin producto no tienen stock: van en cero. El número de cada
 * renglón es el del snapshot de la nota (1, 2, 3... en el orden de sus líneas).
 */
export function loQueVuelveAlStock(
  nota: ReadonlyArray<LineaVenta>,
  venta: ReadonlyArray<LineaVenta>,
  otrasNotas: ReadonlyArray<ReadonlyArray<LineaVenta>>,
  vuelveAlEstante: boolean,
): LoQueVuelveAlStock {
  const queda = new Map<string, number>();
  const sumar = (lineas: ReadonlyArray<LineaVenta>, signo: 1 | -1) => {
    for (const linea of lineas) {
      if (linea.productoId === null) continue;
      const id = linea.productoId.toString();
      queda.set(id, (queda.get(id) ?? 0) + signo * linea.cantidad);
    }
  };
  sumar(venta, 1);
  otrasNotas.forEach((lineas) => sumar(lineas, -1));

  return {
    vuelveAlEstante,
    lineas: nota.map((linea, indice) => {
      if (linea.productoId === null) return { numeroLinea: indice + 1, cantidad: 0 };
      const id = linea.productoId.toString();
      const disponible = Math.max(0, queda.get(id) ?? 0);
      // Tres decimales, como el stock: lo vendido por kilo no deja colas.
      const cantidad = Math.round(Math.min(linea.cantidad, disponible) * 1000) / 1000;
      queda.set(id, disponible - cantidad);
      return { numeroLinea: indice + 1, cantidad };
    }),
  };
}
