/**
 * EL CONTRATO DEL FALLO QUE NO TIENE ARREGLO (P6).
 *
 * Hasta ahora el buzón trataba todo error igual: backoff y a reintentar. Eso
 * está bien para un fallo transitorio (SimpleAPI caído, la base con un hipo),
 * pero es exactamente lo que dejó los 15 cobros del 23-08 reintentando por
 * $53.391 contra una cuenta apagada: un error que NUNCA va a dejar de pasar
 * por más veces que se intente.
 *
 * Un handler que descubre esa clase de fallo lanza ESTO (o un error cuya
 * cadena de `cause` lo contiene), y el buzón deja de reintentar de inmediato:
 * marca el evento como fracasado con este motivo y avisa. El motivo se escribe
 * para la persona que va a mirar la bandeja de fracasados, no para el log.
 */
export class ErrorDefinitivoDeEvento extends Error {
  constructor(readonly motivo: string) {
    super(motivo);
    this.name = 'ErrorDefinitivoDeEvento';
  }
}

/**
 * Busca un `ErrorDefinitivoDeEvento` en el error o en su cadena de `cause`.
 *
 * La cadena importa porque un handler suele envolver el error de más adentro
 * (`new Error('no pude aplicar el cobro', { cause: definitivo })`) y el buzón
 * igual tiene que reconocer que abajo de todo hay un fallo sin arreglo.
 *
 * Además de `instanceof` se compara por `name`: si el módulo se cargara dos
 * veces (dos copias del archivo en el bundle de un test, por ejemplo) el
 * `instanceof` daría false en silencio y el evento volvería a reintentar para
 * siempre, que es justo lo que este contrato existe para impedir.
 */
export function buscarErrorDefinitivo(err: unknown): Error | null {
  const visitados = new Set<unknown>();
  let actual: unknown = err;
  while (actual instanceof Error && !visitados.has(actual)) {
    visitados.add(actual);
    if (actual instanceof ErrorDefinitivoDeEvento || actual.name === 'ErrorDefinitivoDeEvento') {
      return actual;
    }
    actual = (actual as Error & { cause?: unknown }).cause;
  }
  return null;
}
