/**
 * LA ÚNICA BASE DE EXCEPCIONES QUE VIVE EN `shared`.
 *
 * De acá cuelga todo lo que el sistema lanza a propósito: "esto choca con una
 * regla del negocio" o "esto no se puede hacer en el estado en que está". Cada
 * módulo declara la suya (`ErrorDeVentas`, `ErrorDeTesoreria`, …) extendiendo
 * esta, y es dueño de sus excepciones concretas. `shared` no sabe de ventas ni
 * de caja: solo pone el contrato.
 *
 * POR QUÉ EXISTE ESTA CLASE Y NO SE HEREDA DE `Error` A SECAS. El filtro HTTP
 * (`ErrorDeNegocioFilter`) necesita poder distinguir, en tiempo de ejecución,
 * un error de negocio —que se le contesta al comerciante con un 4xx y su
 * `code`— de cualquier otra cosa, que es un 500 y va al log. Sin un ancestro
 * común esa pregunta no se puede hacer: tendría que adivinar mirando el campo
 * `code`, y `code` también lo traen los errores de Node (`ENOENT`,
 * `ECONNREFUSED`) y los de Postgres. Un corte de red se convertiría en un 409
 * y dejaría de loguearse, que es justo el error que más cuesta encontrar.
 *
 * Toda excepción que cuelgue de acá SIGUE SIENDO un `Error`: conserva su
 * `stack`, funciona con `instanceof Error` y se ve normal en cualquier log.
 */
export abstract class ErrorDeNegocio extends Error {
  /**
   * Identificador estable en SCREAMING_SNAKE (`CUENTA_NO_ENCONTRADA`).
   *
   * Es lo que leen las capas de afuera para decidir el status HTTP y qué
   * mostrar. Va aparte del mensaje a propósito: el mensaje está escrito para
   * que lo lea una persona y puede cambiar cuando se redacta mejor; el `code`
   * es contrato con el front y no se toca.
   */
  abstract readonly code: string;

  constructor(message: string) {
    super(message);
    // Sin esto el stack trace dice `Error` en vez del nombre de la clase, y
    // rastrear qué falló en un log de producción se vuelve adivinanza.
    this.name = new.target.name;
    // Con `target: ES2022` esto no hace falta —las clases nativas heredan bien
    // de `Error` y el `instanceof` del filtro funciona igual—, pero cuesta
    // cero y es el seguro por si algún día se baja el target: compilando a ES5
    // la cadena de prototipos se rompe y `instanceof` empieza a dar `false`
    // en silencio, que acá significa contestar 500 a todas las reglas.
    Object.setPrototypeOf(this, new.target.prototype);
  }
}
