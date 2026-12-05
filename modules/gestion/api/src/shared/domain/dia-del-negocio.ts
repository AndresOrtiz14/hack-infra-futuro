import { diaChileno, inicioDelDiaChileno, momentoChileno } from './dia-chileno';

/**
 * EL DÍA DEL NEGOCIO, que no siempre es el día del calendario (24-10-2026).
 *
 * Una botillería que cierra a las 2 de la mañana sigue en la noche del viernes
 * aunque el reloj ya diga sábado. Con el corte a medianoche, el viernes salía
 * partido en dos y el sábado arrancaba con lo que se vendió de madrugada. Cada
 * negocio elige en Configuración a qué hora termina su día (por defecto las
 * 00:00, que es el calendario de siempre); con las 05:00, el día 17 va de las
 * 05:00 del 17 a las 04:59 del 18, hora de Chile.
 *
 * Es la misma idea que la jornada del restaurant (`dia-operativo.ts` allá),
 * pero con la hora que elige el dueño en vez de una fija.
 *
 * Vale para lo que el dueño MIRA por día: el Resumen, Reportes, el Excel de
 * ventas y Mis ventas. NO vale para lo del SII (documentos, folios y libros van
 * por la fecha de emisión, como pide el SII) ni para la caja (el turno ya cruza
 * la medianoche por su cuenta).
 */
export const FIN_DEL_DIA_POR_DEFECTO = '00:00';

const HORA = /^([01]\d|2[0-3]):([0-5]\d)$/;
const UNA_HORA = 60 * 60 * 1000;
const UN_DIA = 24 * UNA_HORA;

/** Hasta qué hora puede terminar el día: más tarde que el mediodía ya no es "la noche de ayer". */
export const FIN_DEL_DIA_MAS_TARDE = '12:00';

/** Si la hora sirve como fin del día: 'HH:MM' entre las 00:00 y las 12:00. */
export function esFinDelDiaValido(hora: string): boolean {
  return HORA.test(hora) && hora <= FIN_DEL_DIA_MAS_TARDE;
}

/** La hora que vale: una que no se entiende (o ninguna) es la medianoche, como antes. */
export function finDelDia(hora: string | null | undefined): string {
  return hora && esFinDelDiaValido(hora) ? hora : FIN_DEL_DIA_POR_DEFECTO;
}

/** Cuántos minutos después de la medianoche termina el día. */
export function minutosDelFinDelDia(hora: string | null | undefined): number {
  const [h, m] = finDelDia(hora).split(':').map(Number);
  return h * 60 + m;
}

function diaSiguiente(dia: string): string {
  return new Date(Date.parse(`${dia.slice(0, 10)}T12:00:00.000Z`) + UN_DIA).toISOString().slice(0, 10);
}

/**
 * El instante en que en Chile es `dia` a la hora `hhmm`. Se prueban los dos
 * desfases de Chile (3 y 4 horas) y vale el que el reloj chileno reconoce; la
 * hora que no existe (el día que se adelanta el reloj) cae en la siguiente.
 */
function instanteChileno(dia: string, hhmm: string): Date {
  const base = Date.parse(`${dia}T${hhmm}:00.000Z`);
  for (const horas of [3, 4]) {
    const candidato = new Date(base + horas * UNA_HORA);
    if (momentoChileno(candidato).slice(0, 16) === `${dia}T${hhmm}`) return candidato;
  }
  return new Date(base + 4 * UNA_HORA);
}

/** El primer instante del día `dia` ('AAAA-MM-DD') del negocio. */
export function inicioDelDiaDelNegocio(dia: string, hora: string | null | undefined): Date {
  const corte = finDelDia(hora);
  const aaaaMmDd = dia.slice(0, 10);
  if (Number.isNaN(Date.parse(`${aaaaMmDd}T00:00:00.000Z`))) return new Date(NaN);
  // A medianoche, exactamente lo de siempre.
  if (corte === FIN_DEL_DIA_POR_DEFECTO) return inicioDelDiaChileno(aaaaMmDd);
  return instanteChileno(aaaaMmDd, corte);
}

/** El último instante del día `dia` del negocio, para `<= hasta`. */
export function finDelDiaDelNegocio(dia: string, hora: string | null | undefined): Date {
  if (Number.isNaN(Date.parse(`${dia.slice(0, 10)}T00:00:00.000Z`))) return new Date(NaN);
  return new Date(inicioDelDiaDelNegocio(diaSiguiente(dia), hora).getTime() - 1);
}

/** A qué día del negocio pertenece un instante ('AAAA-MM-DD'). */
export function diaDelNegocio(instante: Date, hora: string | null | undefined): string {
  const corte = finDelDia(hora);
  const dia = diaChileno(instante);
  if (corte === FIN_DEL_DIA_POR_DEFECTO) return dia;
  const reloj = momentoChileno(instante).slice(11, 16);
  if (reloj >= corte) return dia;
  return new Date(Date.parse(`${dia}T12:00:00.000Z`) - UN_DIA).toISOString().slice(0, 10);
}
