/**
 * LA HORA DEL PROCESO ES LA DE CHILE.
 *
 * Las fechas del documento tributario (`FchEmis`, `TmstFirma`, el día del
 * timbre) se arman con la hora local del proceso, y el SII las lee como hora
 * de Chile. Producción hoy corre en America/Santiago porque el servicio tiene
 * `TZ` puesta en Railway, pero eso vive afuera del código: si alguien la borra
 * o el servicio se mueve, el proceso queda en UTC y las boletas de las 21:00 en
 * adelante salen con la fecha de mañana.
 *
 * Este archivo se importa PRIMERO en `main.ts`, antes que cualquier otra cosa
 * lea la hora. Respeta una `TZ` puesta a propósito (los tests corren en la que
 * les toque) y solo la pone cuando falta.
 */
export const ZONA_DE_CHILE = 'America/Santiago';

/** Pone la zona de Chile si nadie eligió otra. */
export function fijarZonaDeChile(entorno: NodeJS.ProcessEnv = process.env): void {
  entorno.TZ ??= ZONA_DE_CHILE;
}

/** La zona en que de verdad quedó el proceso, según el reloj de Node. */
export function zonaDelProceso(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** Qué decir al arrancar si el proceso no quedó en hora de Chile. `null` si quedó bien. */
export function avisoDeZonaHoraria(zona: string = zonaDelProceso()): string | null {
  if (zona === ZONA_DE_CHILE) return null;
  return (
    `El proceso corre en la zona horaria "${zona}" y no en ${ZONA_DE_CHILE}: las fechas de las boletas ` +
    'se arman con la hora local y el SII las lee como hora de Chile. Revisa la variable TZ del servicio.'
  );
}

fijarZonaDeChile();
