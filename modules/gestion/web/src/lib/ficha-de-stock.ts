/** Cómo se lee una ficha de stock en pantalla. */
export interface LecturaDeLaFicha {
  /** Lo que hay en góndola: nunca menos de cero. */
  enGondola: number
  /** Cuánto falta cuando se vendió más de lo cargado, o `null`. */
  faltan: number | null
  /** Rojo sin stock o con faltante; ámbar bajo el mínimo. */
  tono: string
  /** La plata parada en el estante al costo, o `null` si no se sabe o no hay. */
  plata: number | null
}

/**
 * LA FICHA COMO SE LEE EN EL MOSTRADOR.
 *
 * El saldo negativo se guarda tal cual (RN-02), pero nadie en un mostrador
 * piensa en "menos cincuenta": se lee como 0 en góndola y el faltante al lado.
 * Vive acá porque la tabla (pantalla grande) y las tarjetas (celular) tienen
 * que decir exactamente lo mismo.
 */
export function lecturaDeLaFicha(
  stock: { cantidad: number; bajoMinimo: boolean },
  costo: number | null | undefined,
): LecturaDeLaFicha {
  return {
    enGondola: Math.max(0, stock.cantidad),
    faltan: stock.cantidad < 0 ? -stock.cantidad : null,
    tono: stock.cantidad <= 0 ? 'font-medium text-error' : stock.bajoMinimo ? 'font-medium text-alerta' : '',
    plata: costo && stock.cantidad > 0 ? stock.cantidad * costo : null,
  }
}
