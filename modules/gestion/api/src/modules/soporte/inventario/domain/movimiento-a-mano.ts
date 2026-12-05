/**
 * LO QUE SE PUEDE ANOTAR A MANO EN STOCK (revisión del 28-11-2026, #113).
 *
 * Las entradas y salidas a mano aceptaban cualquier motivo del kardex: una
 * salida podía quedar como "conteo" o "receta", y una entrada como "anulación
 * de venta", ensuciando los informes que leen el kardex por motivo. Ahora cada
 * lado tiene su lista corta.
 *
 * La salida a mano además dice POR QUÉ salió, de una lista: se venció, se
 * rompió, robo, consumo del local u otro. Es lo que el dueño pregunta cuando
 * ve la merma del mes.
 */

/** Lo que entra a mano: lo que llegó, lo que se repuso, el stock de partida, una corrección, lo que se hizo. */
export const MOTIVOS_DE_ENTRADA_A_MANO: readonly string[] = ['compra', 'reposicion', 'inicial', 'ajuste_manual', 'produccion'];

/**
 * Lo que sale a mano: la merma, la corrección y la venta que no pasó por la
 * caja (la usan las integraciones de antes). La salida a mano grande avisa al
 * dueño sea cual sea el motivo: cambiarle el nombre no la esconde.
 */
export const MOTIVOS_DE_SALIDA_A_MANO: readonly string[] = ['merma', 'ajuste_manual', 'venta'];

export const CAUSAS_DE_LA_SALIDA = ['vencido', 'roto', 'robo', 'consumo', 'otro'] as const;
export type CausaDeLaSalida = (typeof CAUSAS_DE_LA_SALIDA)[number];

/** Cómo se lee cada causa en la bitácora y en el aviso. */
export const TEXTO_DE_LA_CAUSA: Record<CausaDeLaSalida, string> = {
  vencido: 'se venció',
  roto: 'se rompió',
  robo: 'robo',
  consumo: 'consumo del local',
  otro: 'otro motivo',
};

export function esMotivoAMano(tipo: 'entrada' | 'salida', motivo: string): boolean {
  return (tipo === 'entrada' ? MOTIVOS_DE_ENTRADA_A_MANO : MOTIVOS_DE_SALIDA_A_MANO).includes(motivo);
}
