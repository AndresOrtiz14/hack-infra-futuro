/**
 * EL TOKEN DE LA CABECERA `Authorization`, LEÍDO DE UNA SOLA FORMA.
 *
 * La cabecera la leen dos piezas: `AuthContextMiddleware`, que decide sobre qué
 * negocio corre la petición, y `JwtStrategy`, que decide si la sesión vale.
 * Cada una la leía a su manera. El middleware solo reconocía `Bearer ` escrito
 * exacto; `passport-jwt` aceptaba `bearer`, `BEARER`, dos espacios, un
 * tabulador o texto después del token. Con cualquiera de esas formas el
 * middleware no veía token, caía al `X-Tenant`, y la estrategia daba la sesión
 * por buena: la sesión de un negocio operando sobre los datos de otro.
 *
 * Por eso las dos llaman a esta función y a ninguna otra. Si una ve token, la
 * otra ve el mismo.
 *
 * QUÉ SE ACEPTA: el esquema `Bearer` en cualquier combinación de mayúsculas
 * (así lo define el estándar HTTP) seguido de espacios o tabuladores y UN
 * token. Lo que traiga algo más después del token no es una sesión.
 *
 * Sin expresiones con retroceso: la cabecera la manda cualquiera.
 */
export function tokenDeLaSesion(cabecera: unknown): string | null {
  if (typeof cabecera !== 'string') return null;
  const partes = cabecera.trim().split(/\s+/);
  if (partes.length !== 2 || partes[0].toLowerCase() !== 'bearer') return null;
  return partes[1];
}
