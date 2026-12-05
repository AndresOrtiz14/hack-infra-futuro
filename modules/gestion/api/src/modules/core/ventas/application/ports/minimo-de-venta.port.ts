export interface ResultadoMinimo {
  permitido: boolean;
  /** Qué decirle al que está atendiendo. Vacío cuando está permitido. */
  mensaje: string;
}

/**
 * Si las cantidades de la venta alcanzan el mínimo de cada producto.
 *
 * POR QUÉ EXISTE: la bodega no vende menos de una caja. Venderle una unidad
 * suelta al precio mayorista es regalar el margen, y hasta acá nada lo impedía:
 * el mínimo vivía en un cartel pegado al mostrador.
 *
 * Es un puerto y no una llamada directa a catálogo por la razón de siempre:
 * ventas no depende de catálogo, depende de un contrato.
 */
export abstract class MinimoDeVentaPort {
  abstract verificar(
    lineas: Array<{ productoId: string | null; cantidad: number }>,
  ): Promise<ResultadoMinimo>;
}
