/**
 * LOS SECRETOS CON LOS QUE SE FIRMAN LAS SESIONES.
 *
 * Los tres puntos que los leían tenían el mismo fallback: `'dev-secret'` y
 * `'dev-refresh-secret'`, dos cadenas que están escritas en este repositorio.
 * Con cualquiera de las dos se forja un token con el `tenantId` que uno quiera.
 * No es escalar privilegios: es entrar como quien sea, en el negocio que sea.
 *
 * Y como no había validación de arranque, la variable mal escrita, el servicio
 * recreado o el secreto rotado a medias dejaban la app andando y firmando con
 * ella. Nada avisaba.
 *
 * En producción, sin la variable, no se arranca. Es el mismo criterio que ya
 * usa `origenesPermitidos()` en `src/main-config.ts` para CORS: mejor un
 * servicio que no levanta —y eso se ve en el healthcheck— que uno que levanta
 * mal y no se ve nunca.
 *
 * Fuera de producción el valor de desarrollo sigue, que es lo que hace que
 * `npm start` y la suite e2e anden sin configurar nada.
 */

/** El secreto del token de acceso: el que viaja en cada request. */
export function secretoDeSesion(): string {
  return obligatorioEnProduccion('JWT_SECRET', 'dev-secret');
}

/** El secreto del token de renovación: el que estira la sesión sin volver a entrar. */
export function secretoDeRenovacion(): string {
  return obligatorioEnProduccion('JWT_REFRESH_SECRET', 'dev-refresh-secret');
}

function obligatorioEnProduccion(variable: string, enDesarrollo: string): string {
  const configurado = process.env[variable];

  // La cadena vacía cuenta como ausente: una variable declarada sin valor es el
  // caso típico del secreto rotado a medias, y `?? ` sola no lo agarra.
  if (configurado != null && configurado.trim() !== '') return configurado;

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      `Falta ${variable}. En producción no se arranca sin él: firmar con el secreto de ` +
        'desarrollo, que está en el repositorio, deja que cualquiera se haga un token del ' +
        'negocio que quiera.',
    );
  }

  return enDesarrollo;
}
