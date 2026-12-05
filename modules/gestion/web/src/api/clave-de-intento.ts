/**
 * Una clave por INTENTO de una operación que mueve plata o stock.
 *
 * El backend la usa como clave de idempotencia: reclama la clave contra un
 * índice único y, si llega dos veces, devuelve lo que ya había en vez de
 * duplicar. Eso convierte el doble toque del mostrador (el botón apretado dos
 * veces, el celular que reintenta porque se cortó el wifi) en un no-op, en vez
 * de en dos cobros, dos abonos o dos deudas.
 *
 * La regla de uso: la clave se genera UNA vez cuando la persona inicia el
 * intento y se conserva mientras ese intento siga vivo, incluidos los
 * reintentos por error de red. Se renueva recién cuando el intento termina
 * bien o cuando la persona empieza uno nuevo. Generar una clave nueva en cada
 * envío es lo mismo que no mandar ninguna.
 *
 * `crypto.randomUUID` donde exista (todo navegador moderno en https o
 * localhost) y una combinación de reloj y azar donde no: lo único que se
 * necesita es que dos intentos distintos no la compartan.
 */
export function nuevaClaveDeIntento(prefijo = 'app'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `${prefijo}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}
