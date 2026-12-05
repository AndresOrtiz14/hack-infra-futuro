/**
 * CUÁNTO DE CADA LOTE SIGUE EN GÓNDOLA (revisión del 28-11-2026).
 *
 * El stock es un solo número por producto y local; los lotes son lo que se
 * anotó al recibir, con su fecha. Antes cada lote se comparaba contra el stock
 * ENTERO: dos lotes de 12 yogures con 12 en la heladera mostraban 24 en riesgo,
 * y si el lote viejo ya se había vendido, "Merma" en ese lote botaba las 12
 * frescas.
 *
 * La regla: lo vendido sale primero de lo más viejo, que es como se repone una
 * góndola. Entonces lo que queda es lo más nuevo: el stock se reparte desde el
 * lote que vence último hacia el que vence primero, y a cada uno le toca como
 * mucho lo que se anotó de él. El lote viejo solo queda en riesgo con lo que
 * los nuevos no alcanzan a explicar.
 *
 * Van TODOS los lotes vigentes del producto en ese local, también los que
 * vencen fuera de la ventana que se está mirando: el de dentro de dos meses
 * también se lleva su parte del stock.
 */

export interface LoteVigente {
  id: string;
  /** 'YYYY-MM-DD'. */
  fecha: string;
  cantidad: number;
  /** Para desempatar dos lotes del mismo día: el anotado después es el más nuevo. */
  anotadoEn: Date;
}

/** Lo que le toca a cada lote, por id. Nunca negativo ni más de lo que se anotó. */
export function enRiesgoPorLote(lotes: readonly LoteVigente[], stock: number): Map<string, number> {
  const delMasNuevo = [...lotes].sort(
    (a, b) => b.fecha.localeCompare(a.fecha) || b.anotadoEn.getTime() - a.anotadoEn.getTime(),
  );
  const resultado = new Map<string, number>();
  let queda = Math.max(stock, 0);
  for (const lote of delMasNuevo) {
    const leToca = Math.min(Math.max(lote.cantidad, 0), queda);
    resultado.set(lote.id, redondear(leToca));
    queda = redondear(queda - leToca);
  }
  return resultado;
}

/** Tres decimales, como guarda la base: 0,1 + 0,2 no deja una sobra de 0,00000000000000004 kg. */
function redondear(n: number): number {
  return Math.round(n * 1000) / 1000;
}
