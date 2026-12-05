/**
 * El día calendario chileno de un instante, en formato 'AAAA-MM-DD'.
 *
 * POR QUÉ NO `toISOString().slice(0, 10)`: eso da el día en UTC, y Chile va
 * atrás de UTC (−4 en invierno, −3 en verano). Un cierre de caja hecho a las
 * 21:00 del martes en Chile ya es miércoles en UTC, así que el comerciante veía
 * su cierre de hoy fechado mañana. Pega justo en los negocios que cierran de
 * noche: restaurant, botillería, almacén de barrio.
 *
 * POR QUÉ NO RESTAR 4 HORAS A MANO: el offset de Chile cambia con el horario de
 * verano. Un `-4` fijo deja la fecha corrida medio año. `Intl` con
 * 'America/Santiago' aplica el offset que correspondía a ESE instante.
 *
 * `en-CA` es el locale que formatea como 'AAAA-MM-DD', que es el orden que
 * espera todo el resto (columnas `date`, payloads del SII, la UI).
 */
const FORMATO_DIA_CHILENO = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Santiago',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function diaChileno(instante: Date): string {
  return FORMATO_DIA_CHILENO.format(instante);
}

/**
 * El camino inverso: el día chileno 'AAAA-MM-DD' como rango de instantes, para
 * comparar contra columnas `timestamptz` ("lo cobrado el 17").
 *
 * POR QUÉ NO LA MEDIANOCHE DEL SERVIDOR: producción corre en UTC, así que "el
 * 17" iba de las 20:00 del 16 a las 19:59 del 17 en Chile. Lo cobrado a las
 * 21:00 se iba al reporte del día siguiente.
 *
 * POR QUÉ PROBAR +3 Y +4 HORAS: Chile va 3 o 4 horas detrás de UTC según la
 * época. El día arranca en el primero de los dos candidatos que `diaChileno`
 * ya reconoce como ese día. Eso cubre también los días de cambio de hora: el
 * día en que empieza el horario de verano las 00:00 no existen y el día arranca
 * a la 01:00, que es el mismo instante que el candidato de +4.
 */
const UNA_HORA = 60 * 60 * 1000;

export function inicioDelDiaChileno(dia: string): Date {
  const aaaaMmDd = dia.slice(0, 10);
  const medianocheUtc = Date.parse(`${aaaaMmDd}T00:00:00.000Z`);
  // Una fecha que no se entiende sale como `Invalid Date`, igual que antes.
  if (Number.isNaN(medianocheUtc)) return new Date(NaN);
  const conTresHoras = new Date(medianocheUtc + 3 * UNA_HORA);
  if (diaChileno(conTresHoras) === aaaaMmDd) return conTresHoras;
  return new Date(medianocheUtc + 4 * UNA_HORA);
}

/** El último instante del día chileno `dia`, para `<= hasta`. */
export function finDelDiaChileno(dia: string): Date {
  const medianocheUtc = Date.parse(`${dia.slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(medianocheUtc)) return new Date(NaN);
  const diaSiguiente = new Date(medianocheUtc + 24 * UNA_HORA).toISOString().slice(0, 10);
  return new Date(inicioDelDiaChileno(diaSiguiente).getTime() - 1);
}

/**
 * El mismo instante con la hora, como 'AAAA-MM-DDTHH:MI:SS', que es el formato
 * de fecha y hora que pide el SII: sin zona, sin milisegundos y sin la Z.
 *
 * Vale la misma razón de arriba, y acá pega más fuerte: un documento firmado a
 * las 21:00 en Chile lleva la marca de tiempo del día siguiente si se arma en
 * UTC, y eso el SII lo lee como emitido fuera de fecha.
 *
 * `hourCycle: 'h23'` no es adorno: sin eso, la medianoche puede salir como
 * '24:00:00', que no es una hora válida para el SII.
 */
const FORMATO_MOMENTO_CHILENO = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Santiago',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function momentoChileno(instante: Date): string {
  const partes = new Map(
    FORMATO_MOMENTO_CHILENO.formatToParts(instante).map((parte) => [parte.type, parte.value]),
  );

  return (
    `${partes.get('year')}-${partes.get('month')}-${partes.get('day')}` +
    `T${partes.get('hour')}:${partes.get('minute')}:${partes.get('second')}`
  );
}

/**
 * El mismo instante escrito para una PERSONA: 'el lunes 10 de agosto a las 09:30'.
 *
 * Existe porque hay mensajes de error que nombran un momento y los tiene que
 * entender el comerciante, no un sistema. Un turno que quedó abierto se
 * reconoce por el día de la semana ("ah, el domingo") mucho antes que por una
 * fecha, y sin la hora no se distingue el turno de la mañana del de la tarde.
 *
 * Misma zona horaria que el resto del archivo, y por la misma razón: un turno
 * abierto a las 21:00 del martes en Chile es miércoles en UTC, y decirle al
 * comerciante un día que él no trabajó lo manda a buscar donde no hay nada.
 */
const FORMATO_EN_PALABRAS = new Intl.DateTimeFormat('es-CL', {
  timeZone: 'America/Santiago',
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function fechaEnPalabras(instante: Date): string {
  const partes = new Map(FORMATO_EN_PALABRAS.formatToParts(instante).map((p) => [p.type, p.value]));
  return (
    `${partes.get('weekday')} ${partes.get('day')} de ${partes.get('month')} ` +
    `a las ${partes.get('hour')}:${partes.get('minute')}`
  );
}
