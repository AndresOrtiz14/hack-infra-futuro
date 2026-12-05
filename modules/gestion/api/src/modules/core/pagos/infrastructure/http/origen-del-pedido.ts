import { Request } from 'express';

/**
 * El origen del front que hizo el pedido: la cabecera `Origin`, que el
 * navegador pone solo en los POST, o el origen del `Referer` si no vino. Null
 * si no hay ninguno: sin origen no hay a dónde volver.
 */
export function origenDelPedido(req: Request): string | null {
  const origen = req.headers.origin;
  if (typeof origen === 'string' && origen !== '' && origen !== 'null') {
    return origen;
  }
  const referer = req.headers.referer;
  if (typeof referer === 'string' && referer !== '') {
    try {
      return new URL(referer).origin;
    } catch {
      return null;
    }
  }
  return null;
}
