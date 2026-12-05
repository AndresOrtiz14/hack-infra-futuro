/**
 * ESPERAR EL TURNO SIN OCUPAR NADA.
 *
 * Reparte turnos dentro de este proceso con dos reglas:
 *
 * 1. De a uno por llave (por negocio), en orden de llegada.
 * 2. No más de `aLaVez` trabajos corriendo en total, sean de quien sean.
 *
 * El que espera, espera en memoria: una promesa, sin conexión a la base ni
 * nada más tomado. Es la mitad que le faltaba a `CandadoDelNegocioAdapter`, que
 * hacía la fila dentro de Postgres y por eso cada uno que esperaba tenía una
 * conexión ocupada (ver ese archivo).
 *
 * EL ORDEN IMPORTA: primero la fila del negocio y después el cupo general. Así
 * un negocio con veinte pedidos encolados ocupa a lo más UN cupo a la vez, y no
 * deja a los demás esperando detrás de sus veinte.
 *
 * LA FILA DE UN NEGOCIO TIENE TOPE. Sin él, un bucle que pide lo mismo sin
 * parar deja miles de promesas vivas. Lo que no cabe se rechaza al tiro con
 * `FilaLlenaError`, que es más honesto que hacerlo esperar minutos.
 */
export class FilaLlenaError extends Error {
  constructor(llave: string) {
    super(`Hay demasiados trabajos esperando su turno para "${llave}"`);
    this.name = 'FilaLlenaError';
  }
}

interface Fila {
  /** Se resuelve cuando termina el último que entró a la fila. Nunca rechaza. */
  ultimo: Promise<void>;
  /** Los que están en la fila: el que corre más los que esperan. */
  enFila: number;
}

export class TurnosEnMemoria {
  private readonly filas = new Map<string, Fila>();
  private enCurso = 0;
  private readonly esperandoCupo: Array<() => void> = [];

  constructor(
    /** Cuántos trabajos pueden correr a la vez, entre todas las llaves. */
    private readonly aLaVez: number,
    /** Cuántos pueden estar esperando detrás del que corre, por llave. */
    private readonly esperandoPorLlave: number,
  ) {}

  async conTurno<T>(llave: string, trabajo: () => Promise<T>): Promise<T> {
    const fila = this.filas.get(llave) ?? { ultimo: Promise.resolve(), enFila: 0 };
    if (fila.enFila > this.esperandoPorLlave) {
      throw new FilaLlenaError(llave);
    }
    fila.enFila += 1;
    this.filas.set(llave, fila);

    const anterior = fila.ultimo;
    let avisarAlSiguiente!: () => void;
    fila.ultimo = new Promise<void>((resolver) => {
      avisarAlSiguiente = resolver;
    });

    try {
      await anterior;
      await this.tomarCupo();
      try {
        return await trabajo();
      } finally {
        this.soltarCupo();
      }
    } finally {
      fila.enFila -= 1;
      // La fila vacía se olvida: el mapa no crece con cada negocio que pasó.
      if (fila.enFila === 0) this.filas.delete(llave);
      avisarAlSiguiente();
    }
  }

  private tomarCupo(): Promise<void> {
    if (this.enCurso < this.aLaVez) {
      this.enCurso += 1;
      return Promise.resolve();
    }
    return new Promise<void>((resolver) => this.esperandoCupo.push(resolver));
  }

  private soltarCupo(): void {
    const siguiente = this.esperandoCupo.shift();
    // El cupo pasa de mano en mano: si hay alguien esperando lo recibe sin que
    // `enCurso` baje, así nadie que llegue justo ahora se le cuela.
    if (siguiente !== undefined) siguiente();
    else this.enCurso -= 1;
  }
}
