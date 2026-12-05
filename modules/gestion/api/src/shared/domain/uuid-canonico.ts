/**
 * UN UUID ESCRITO DE UNA SOLA FORMA: minúsculas, sin llaves, con los guiones
 * en su lugar (8-4-4-4-12). `null` si no es un uuid.
 *
 * Postgres acepta el mismo uuid escrito de muchas maneras (mayúsculas, entre
 * `{}`, sin guiones, con los guiones en otro lado) y lo trata como el mismo.
 * Nosotros no: un negocio que llega por `X-Tenant` se usa como parte de llaves
 * (el tope de intentos por cuenta) y se firma en la sesión. Con cada forma de
 * escribirlo, el tope empezaba de cero y la sesión llevaba un id distinto al
 * de la base. Por eso todo id de negocio que viene de afuera pasa por acá.
 *
 * Sin expresiones con retroceso: el valor viene de una cabecera que manda
 * cualquiera, y se corta antes de mirar si es demasiado largo.
 */
export function uuidCanonico(valor: unknown): string | null {
  if (typeof valor !== 'string' || valor.length > 64) return null;
  const hex = valor.trim().toLowerCase().replace(/[{}-]/g, '');
  if (!/^[0-9a-f]{32}$/.test(hex)) return null;
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
