/**
 * EL INTERRUPTOR QUE APAGA LOS TOPES POR IP, Y DÓNDE NO SIRVE.
 *
 * `THROTTLE_OFF=true` existe para la suite e2e: hace decenas de logins y altas
 * seguidas desde la misma IP (127.0.0.1) y se cortaría sola. Hasta acá se leía
 * crudo en cada controller, así que la misma variable puesta por error en
 * Railway dejaba el login sin tope en producción, sin que nada avisara.
 *
 * Ahora en producción se IGNORA. No se eligió "no arrancar": una variable de
 * pruebas olvidada en el servicio no justifica dejar al comerciante sin
 * sistema, y lo único que importa es que no apague nada.
 *
 * Los topes por CUENTA (intentos de entrar, clave del administrador) no pasan
 * por acá: no se apagan nunca, ni en los tests.
 */
export function topesApagados(entorno: NodeJS.ProcessEnv = process.env): boolean {
  return entorno.THROTTLE_OFF === 'true' && entorno.NODE_ENV !== 'production';
}

/**
 * El tope que va en el `@Throttle`, o uno inalcanzable si están apagados.
 *
 * Un número enorme en vez de sacar el decorador: así los handlers declaran el
 * mismo tope en todos los entornos y el test de la metadata sigue mirando lo
 * mismo.
 */
export function tope(limite: number, entorno: NodeJS.ProcessEnv = process.env): number {
  return topesApagados(entorno) ? 1_000_000 : limite;
}
