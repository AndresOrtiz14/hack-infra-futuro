/**
 * Escalera de alertas de vencimiento compartida por CAF y certificado digital
 * (RN-11, RN-13): se avisa a los 60, 30, 15 y 7 días de que algo venza, una
 * sola vez por nivel. El reloj SIEMPRE llega por parámetro (`hoy: Date`).
 */

export const ESCALERA_ALERTAS = [60, 30, 15, 7] as const;

export type NivelAlerta = (typeof ESCALERA_ALERTAS)[number];

const MS_POR_DIA = 24 * 60 * 60 * 1000;

/**
 * Días completos que faltan para `vencimiento` (redondeo hacia arriba:
 * "mañana vence" = 1). 0 o negativo = ya vencido.
 */
export function diasHastaVencimiento(hoy: Date, vencimiento: Date): number {
  return Math.ceil((vencimiento.getTime() - hoy.getTime()) / MS_POR_DIA);
}

/**
 * Nivel de la escalera que corresponde a los días restantes: el peldaño más
 * urgente que ya se alcanzó. `null` si falta más de 60 días o si ya venció
 * (vencido se pregunta con estaVencido, no con la escalera).
 */
export function nivelAlertaPara(diasRestantes: number): NivelAlerta | null {
  if (diasRestantes <= 0) {
    return null;
  }
  for (const nivel of [...ESCALERA_ALERTAS].reverse()) {
    if (diasRestantes <= nivel) {
      return nivel;
    }
  }
  return null;
}

/**
 * El día calendario UTC de un instante, en formato 'AAAA-MM-DD'.
 *
 * POR QUÉ UTC Y NO CHILENO, que es lo que uno esperaría en este repo: esto se
 * usa SOLO para leer `fechaAutorizacion`, que no es un instante de verdad. El
 * CAF del SII trae la fecha sin hora (`<FA>2026-01-10</FA>`) y el parser la
 * arma con `new Date('2026-01-10')`, que JavaScript interpreta como medianoche
 * UTC. Leerla en UTC devuelve exactamente el día que escribió el SII; leerla en
 * hora chilena la correría un día para atrás, y el CAF vencería antes de lo que
 * corresponde.
 *
 * Para `hoy`, que sí es un instante real, va `diaChileno` — ver `Caf`.
 */
export function diaUtc(instante: Date): string {
  return instante.toISOString().slice(0, 10);
}

/**
 * Suma meses calendario a un día 'AAAA-MM-DD' clavando el número de día; si el
 * mes destino es más corto (31-ago + 6 → feb) se ajusta al último día del mes.
 *
 * POR QUÉ SOBRE LAS PARTES Y NO SOBRE UN `Date`: la versión anterior hacía
 * `getDate()` / `setMonth()`, que son operaciones de calendario LOCAL sobre un
 * instante. El mismo CAF vencía en días distintos según el huso del servidor —
 * producción corre en UTC y las máquinas de desarrollo en Chile, así que la
 * regla más delicada del módulo daba dos respuestas. Acá no hay ningún `Date`
 * intermedio del que se pueda colar la zona del proceso.
 */
export function sumarMesesADia(dia: string, meses: number): string {
  const [anio, mes, diaDelMes] = dia.split('-').map(Number);

  const totalMeses = anio * 12 + (mes - 1) + meses;
  const anioDestino = Math.floor(totalMeses / 12);
  const mesDestino = (totalMeses % 12) + 1;

  // `Date.UTC(a, mesDestino, 0)` es el día 0 del mes SIGUIENTE, o sea el último
  // del mes destino (el mes de `Date.UTC` va de 0 a 11).
  const ultimoDelMesDestino = new Date(Date.UTC(anioDestino, mesDestino, 0)).getUTCDate();
  const diaDestino = Math.min(diaDelMes, ultimoDelMesDestino);

  return [
    String(anioDestino).padStart(4, '0'),
    String(mesDestino).padStart(2, '0'),
    String(diaDestino).padStart(2, '0'),
  ].join('-');
}

/**
 * Días completos entre dos días 'AAAA-MM-DD'. Negativo si `hasta` ya pasó.
 *
 * Usa `Date.UTC` para las dos puntas: como los dos son días de calendario y no
 * instantes, el huso no participa y el horario de verano tampoco puede meter
 * una diferencia de una hora que redondee mal.
 */
export function diasEntreDias(desde: string, hasta: string): number {
  return (aInstanteUtc(hasta) - aInstanteUtc(desde)) / MS_POR_DIA;
}

function aInstanteUtc(dia: string): number {
  const [anio, mes, diaDelMes] = dia.split('-').map(Number);
  return Date.UTC(anio, mes - 1, diaDelMes);
}
