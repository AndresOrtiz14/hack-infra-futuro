/**
 * LAS FECHAS QUE DEVUELVE FLOW, A INSTANTES.
 *
 * Flow las manda como texto, `'2018-06-27 00:00:00'`, sin zona. La
 * documentación no dice en qué zona están; se leen como hora de Chile
 * (America/Santiago), que es donde opera Flow y la única lectura que no corre
 * los períodos varias horas. Confirmado contra el sandbox el 18-09-2026: una
 * suscripción creada a las 23:49 de Chile vino con `created` 23:49:03.
 *
 * Se aceptan también las variantes que la propia documentación escribe mal
 * (`hh:mm.ss`) y la fecha sola (`yyyy-mm-dd`).
 */
const PATRON = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?:[:.](\d{2}))?)?/;

const FORMATO_SANTIAGO = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Santiago',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const MS_POR_DIA = 86_400_000;

/** Cuántos milisegundos va Santiago adelante (negativo: atrás) de UTC en ese instante. */
function desfaseDeSantiago(instante: number): number {
  const partes = new Map(FORMATO_SANTIAGO.formatToParts(new Date(instante)).map((p) => [p.type, p.value]));
  const comoSiFueraUtc = Date.UTC(
    Number(partes.get('year')),
    Number(partes.get('month')) - 1,
    Number(partes.get('day')),
    Number(partes.get('hour')),
    Number(partes.get('minute')),
    Number(partes.get('second')),
  );
  return comoSiFueraUtc - Math.floor(instante / 1000) * 1000;
}

/**
 * El instante de una hora de reloj de Santiago.
 *
 * El desfase depende del instante, así que se calcula, se prueba y se corrige.
 * El caso raro es el día que se adelanta el reloj: la medianoche de ese día no
 * existe en Chile (de 23:59:59 salta a 01:00), ningún candidato calza, y se
 * toma el de después del salto, que es cuando ese día empieza de verdad.
 */
function instanteEnSantiago(anio: number, mes: number, dia: number, hora: number, minuto: number, segundo: number): Date {
  const comoSiFueraUtc = Date.UTC(anio, mes - 1, dia, hora, minuto, segundo);
  const primerDesfase = desfaseDeSantiago(comoSiFueraUtc);
  const primero = comoSiFueraUtc - primerDesfase;
  const segundoDesfase = desfaseDeSantiago(primero);
  if (segundoDesfase === primerDesfase) {
    return new Date(primero);
  }
  const segundoCandidato = comoSiFueraUtc - segundoDesfase;
  if (desfaseDeSantiago(segundoCandidato) === segundoDesfase) {
    return new Date(segundoCandidato);
  }
  return new Date(Math.max(primero, segundoCandidato));
}

interface FechaLeida {
  anio: number;
  mes: number;
  dia: number;
  hora: number;
  minuto: number;
  segundo: number;
}

function leer(texto: unknown): FechaLeida | null {
  if (typeof texto !== 'string') {
    return null;
  }
  const partes = PATRON.exec(texto.trim());
  if (partes === null) {
    return null;
  }
  return {
    anio: Number(partes[1]),
    mes: Number(partes[2]),
    dia: Number(partes[3]),
    hora: Number(partes[4] ?? 0),
    minuto: Number(partes[5] ?? 0),
    segundo: Number(partes[6] ?? 0),
  };
}

/** Una fecha de Flow como instante, o `null` si no viene o no se entiende. */
export function fechaDeFlow(texto: unknown): Date | null {
  const fecha = leer(texto);
  if (fecha === null) {
    return null;
  }
  return instanteEnSantiago(fecha.anio, fecha.mes, fecha.dia, fecha.hora, fecha.minuto, fecha.segundo);
}

/**
 * EL FIN DE UN PERÍODO DE FLOW, COMO INSTANTE EXCLUSIVO.
 *
 * Flow escribe el fin del período como el ÚLTIMO DÍA que cubre, a las 00:00:
 * en su ejemplo, el importe del `2018-06-27` al `2018-07-26` tiene el
 * siguiente intento el `2018-07-27`, y la suscripción con un día de prueba
 * empieza y termina el `2018-06-26` y cobra el `2018-06-27`. Leído tal cual, el
 * negocio perdería el último día que pagó.
 *
 * Por eso, cuando la hora es 00:00:00, el fin es el comienzo del día
 * siguiente. Con cualquier otra hora se respeta el instante.
 */
export function finDePeriodoDeFlow(texto: unknown): Date | null {
  const fecha = leer(texto);
  if (fecha === null) {
    return null;
  }
  const instante = instanteEnSantiago(fecha.anio, fecha.mes, fecha.dia, fecha.hora, fecha.minuto, fecha.segundo);
  if (fecha.hora !== 0 || fecha.minuto !== 0 || fecha.segundo !== 0) {
    return instante;
  }
  // Al día siguiente por el calendario, no sumando 24 horas: el día del
  // cambio de horario dura 23 o 25.
  const siguiente = new Date(Date.UTC(fecha.anio, fecha.mes - 1, fecha.dia) + MS_POR_DIA);
  return instanteEnSantiago(siguiente.getUTCFullYear(), siguiente.getUTCMonth() + 1, siguiente.getUTCDate(), 0, 0, 0);
}
