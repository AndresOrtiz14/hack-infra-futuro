import { createHmac } from 'node:crypto';

/** Un parámetro de un servicio de Flow, antes de pasar a texto. */
export type ParametroFlow = string | number;

/**
 * EL TEXTO QUE SE FIRMA, tal como lo describe la documentación de Flow
 * (https://developers.flow.cl/api, "¿Cómo firmar con su SecretKey?"):
 *
 * - todos los parámetros menos `s`, que es donde va la firma;
 * - ordenados alfabéticamente, ascendente, por NOMBRE;
 * - concatenados como nombre y valor seguidos, sin separadores.
 *
 * El ejemplo de la documentación, `{ apiKey: 'XXXX-XXXX-XXXX', currency: 'CLP',
 * amount: 5000 }`, da `amount5000apiKeyXXXX-XXXX-XXXXcurrencyCLP`, y está fijado
 * en el test.
 *
 * El orden es el de los códigos de carácter (el `sort($keys)` de PHP del
 * ejemplo de Flow), no el de un diccionario: con nombres ASCII como los de Flow
 * (`url_return`, `apiKey`) los dos coinciden en todo lo que usamos, pero
 * `localeCompare` no garantiza lo mismo en todas las máquinas.
 */
export function textoAFirmarFlow(parametros: Readonly<Record<string, ParametroFlow>>): string {
  return Object.keys(parametros)
    .filter((nombre) => nombre !== 's')
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((nombre) => `${nombre}${String(parametros[nombre])}`)
    .join('');
}

/**
 * La firma de un llamado a Flow: HMAC-SHA256 del texto ordenado, con la
 * `secretKey` del comercio como llave, en hexadecimal (lo que devuelve el
 * `hash_hmac` de PHP del ejemplo oficial). Va en el parámetro `s`.
 */
export function firmarParametrosFlow(parametros: Readonly<Record<string, ParametroFlow>>, secretKey: string): string {
  return createHmac('sha256', secretKey).update(textoAFirmarFlow(parametros), 'utf8').digest('hex');
}
