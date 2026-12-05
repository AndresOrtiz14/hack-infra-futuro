/**
 * LA DIRECCIÓN DONDE EL COMPRADOR VE SU BOLETA: `<URL_PUBLICA>/boleta/<id>`.
 *
 * La misma que arma el PDF (`FiscalConsultaPublicaAdapter` en ventas), sin el
 * subdominio del negocio: el que escanea es un comprador, no un usuario.
 */
const URL_PUBLICA_POR_DEFECTO = 'https://higestio.com';

export function enlaceDeConsulta(dteId: string, env: NodeJS.ProcessEnv = process.env): string {
  const base = (env.URL_PUBLICA ?? URL_PUBLICA_POR_DEFECTO).replace(/\/+$/, '');
  return `${base}/boleta/${dteId}`;
}
