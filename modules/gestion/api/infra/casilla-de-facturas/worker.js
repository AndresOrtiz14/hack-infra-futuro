/**
 * LA CASILLA DE FACTURAS: el correo que llega a <negocio>@facturas.higestio.com.
 *
 * Los proveedores mandan el XML de cada factura al correo que el negocio
 * registró en el SII. Cloudflare recibe ese correo y este Worker se lo pasa
 * entero, tal cual llegó, a la API, que saca los XML y los deja en la bandeja
 * del negocio dueño de la dirección.
 *
 * NO SE PIERDE NINGUNO. El correo se reenvía a la dirección de respaldo
 * (verificada en Email Routing) siempre que no haya quedado entero en la
 * bandeja:
 *   - la API no respondió, tardó demasiado o contestó algo que no es 200
 *     (caída, sin llave configurada, correo demasiado grande, mal armado);
 *   - la API contestó 200 pero pidió copia (`guardarCopia`): la dirección no es
 *     de nadie, el negocio no tiene RUT, venía a nombre de otro, no traía
 *     facturas o se pasó de los topes.
 * Desde el respaldo, Gestio lo ve y lo resuelve a mano.
 *
 * Variables del Worker:
 *   DESTINO   https://api.higestio.com/api/correo-entrante/facturas
 *   LLAVE     (secreta) la misma que CASILLA_LLAVE en higestio-api
 *   RESPALDO  una dirección verificada en Email Routing
 */
const ESPERA_MAXIMA_MS = 25_000;

export default {
  async email(message, env) {
    let guardarCopia = true;
    try {
      const crudo = await new Response(message.raw).arrayBuffer();
      const respuesta = await fetch(env.DESTINO, {
        method: 'POST',
        headers: {
          'content-type': 'message/rfc822',
          'x-llave-de-la-casilla': env.LLAVE,
          'x-para': message.to,
        },
        body: crudo,
        signal: AbortSignal.timeout(ESPERA_MAXIMA_MS),
      });
      if (respuesta.ok) {
        const resultado = await respuesta.json().catch(() => ({ guardarCopia: true }));
        guardarCopia = resultado.guardarCopia !== false;
      } else {
        console.log(`La API no recibió el correo para ${message.to}: ${respuesta.status}`);
      }
    } catch (error) {
      console.log(`No se pudo entregar el correo para ${message.to}: ${error}`);
    }

    if (!guardarCopia) return;
    if (env.RESPALDO) {
      await message.forward(env.RESPALDO);
      return;
    }
    message.setReject('No pudimos recibir la factura ahora. Intenta de nuevo más tarde.');
  },
};
