/** Una cifra de la ficha de boletas del Resumen. */
export interface CifraDeBoletas {
  valor: number
  etiqueta: string
}

/**
 * QUÉ NÚMEROS MUESTRA LA FICHA DE BOLETAS.
 *
 * Con IVA, exentas y totales es como las separa el SII, y sirve al que vende
 * de las dos. Al que no vende nada exento le decía "16 · 0 · 16" todos los días:
 * un cero y un número repetido. En ese caso va un solo número.
 */
export function cifrasDeBoletas(boletas: { total: number; exentas: number; afectas: number }): CifraDeBoletas[] {
  if (boletas.exentas === 0) return [{ valor: boletas.total, etiqueta: 'con IVA' }]
  return [
    { valor: boletas.afectas, etiqueta: 'con IVA' },
    { valor: boletas.exentas, etiqueta: 'exentas' },
    { valor: boletas.total, etiqueta: 'totales' },
  ]
}
