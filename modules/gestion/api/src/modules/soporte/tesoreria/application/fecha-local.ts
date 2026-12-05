/**
 * FECHAS DE CALENDARIO SIN HORA, EN HORA LOCAL DEL SERVIDOR.
 *
 * "El abono del 16 de agosto" es un día, no un instante. `new Date('2026-08-16')`
 * es la medianoche UTC, que en Chile (UTC-4) es las 20:00 del día 15: guardado
 * en una columna `date` cae en el día equivocado, y comparado con `>= desde`
 * incluye cuatro horas del día anterior. Estas dos funciones convierten
 * `YYYY-MM-DD` ↔ `Date` usando los componentes LOCALES, que es lo que quiere
 * decir una fecha de calendario en el negocio.
 *
 * El `Date` que sale de acá TRANSPORTA UN DÍA hasta una columna `date`: la ida
 * y la vuelta usan la misma zona, así que el día llega entero con cualquier
 * zona de servidor. No es un instante y no se compara contra un `timestamptz`:
 * producción corre en UTC y "el 17" dejaría afuera lo cobrado después de las
 * 20:00 en Chile. Para eso están `inicioDelDiaChileno` y `finDelDiaChileno`
 * (`@shared/domain/dia-chileno`).
 */
export function fechaLocalDesde(yyyyMmDd: string): Date {
  const [a, m, d] = yyyyMmDd.slice(0, 10).split('-').map(Number);
  return new Date(a, m - 1, d, 0, 0, 0, 0);
}

export function aFechaLocal(fecha: Date): string {
  const a = fecha.getFullYear();
  const m = String(fecha.getMonth() + 1).padStart(2, '0');
  const d = String(fecha.getDate()).padStart(2, '0');
  return `${a}-${m}-${d}`;
}
