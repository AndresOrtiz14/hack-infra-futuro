/**
 * CON QUÉ SE LE HABLA AL PROVEEDOR EN NOMBRE DEL COMERCIO.
 *
 * Es plata ajena: con esto se le cobra a los clientes del negocio. Por eso
 * vive cifrada con el cofre en la base, nunca sale por la API ni al log, y el
 * agregado es el único que la toca.
 *
 * - `oauth`: Mercado Pago (y el simulado). El token dura 180 días y se renueva
 *   con el `refreshToken`, que Mercado Pago cambia en cada renovación.
 *   `refreshToken` y `venceEl` pueden faltar en las conexiones que nacieron de
 *   una terminal vieja, donde el dueño pegaba el Access Token a mano.
 * - `api_key`: la credencial que pegó el dueño, una sola por comercio y sirve
 *   para todas sus máquinas: la API key de TUU, o el Access Token de producción
 *   de la cuenta de Mercado Pago cuando se conecta sin el botón. No tiene con
 *   qué renovarse ni fecha de vencimiento.
 * - `ninguna`: la conexión desconectada, o la simulada que viene de antes.
 */
export type CredencialPos =
  | { tipo: 'oauth'; accessToken: string; refreshToken: string | null; venceEl: Date | null }
  | { tipo: 'api_key'; apiKey: string }
  | { tipo: 'ninguna' };

/** Lo que devuelve el proveedor al autorizar o al renovar. */
export interface TokensOAuth {
  accessToken: string;
  refreshToken: string | null;
  venceEl: Date | null;
}

/** El secreto con el que se llama al proveedor, o null si la conexión no tiene. */
export function secretoDe(credencial: CredencialPos): string | null {
  if (credencial.tipo === 'oauth') {
    return credencial.accessToken;
  }
  if (credencial.tipo === 'api_key') {
    return credencial.apiKey;
  }
  return null;
}
