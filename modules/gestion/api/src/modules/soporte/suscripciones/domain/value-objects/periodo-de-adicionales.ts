import { createHash } from 'node:crypto';

/** Flow no cobra menos de esto en CLP: un proporcional menor no se cobra y se suma igual. */
export const MONTO_MINIMO_DEL_CARGO = 350;

/** Un período de cobro en días chilenos 'AAAA-MM-DD'. `hasta` es exclusivo. */
export interface PeriodoDeAdicionales {
  desde: string;
  hasta: string;
}

const MS_POR_DIA = 24 * 60 * 60 * 1000;

function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / MS_POR_DIA);
}

/** El mismo día `meses` después; si no existe (31 de enero más un mes), el último del mes. */
export function diaMasMeses(dia: string, meses: number): string {
  const [anio, mes, numero] = dia.split('-').map(Number);
  const ultimoDelMes = new Date(Date.UTC(anio, mes - 1 + meses + 1, 0)).getUTCDate();
  return new Date(Date.UTC(anio, mes - 1 + meses, Math.min(numero, ultimoDelMes))).toISOString().slice(0, 10);
}

/**
 * El período mensual en que cae `hoy`, contado desde `ancla`: los cobros
 * mensuales de los adicionales de un plan anual parten el día del cobro del año.
 */
export function periodoMensualDesde(ancla: string, hoy: string): PeriodoDeAdicionales {
  let meses = 0;
  while (diaMasMeses(ancla, meses + 1) <= hoy) {
    meses += 1;
  }
  return { desde: diaMasMeses(ancla, meses), hasta: diaMasMeses(ancla, meses + 1) };
}

/** Lo que falta del período por esa diferencia mensual. Hoy cuenta como día que queda. */
export function montoProporcional(diferenciaMensual: number, periodo: PeriodoDeAdicionales, hoy: string): number {
  const total = diasEntre(periodo.desde, periodo.hasta);
  const quedan = Math.min(Math.max(diasEntre(hoy, periodo.hasta), 0), total);
  return Math.round((diferenciaMensual * quedan) / total);
}

function huella(texto: string): string {
  return createHash('sha256').update(texto).digest('hex').slice(0, 32);
}

/** El cobro mensual de un negocio en un período: reintentarlo nunca cobra dos veces. */
export function referenciaDelCobroMensual(negocioId: string, periodoDesde: string): string {
  return `adm-${huella(`${negocioId}|${periodoDesde}`)}`;
}

/** El proporcional de una solicitud: mismo negocio, período, de dónde parte y adónde llega. */
export function referenciaDelProporcional(
  negocioId: string,
  periodoDesde: string,
  antes: unknown,
  despues: unknown,
): string {
  return `adp-${huella(`${negocioId}|${periodoDesde}|${JSON.stringify(antes)}|${JSON.stringify(despues)}`)}`;
}
