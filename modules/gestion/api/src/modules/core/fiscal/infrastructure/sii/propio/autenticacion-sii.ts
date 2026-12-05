import { EnvioRechazadoPorElSiiException, SiiNoDisponibleException } from '../../../fiscal.exceptions';
import { AmbienteSii } from '../../../domain/value-objects/ambiente-sii.vo';
import { motivoDelSii } from '../motivo-del-sii';
import { firmarEnvolviendo, type CredencialesDeFirma } from './xmldsig.firmador';
import { motivoDeConfiguracion } from './corte-del-envio';

/**
 * ENTRAR AL SII.
 *
 * Antes de mandarle un solo documento hay que identificarse, y son dos pasos:
 *
 *   1. se le pide una SEMILLA, que es un número que el SII inventa y que sirve
 *      una sola vez. Esto no pide autenticación de ningún tipo,
 *   2. se le devuelve esa misma semilla FIRMADA con el certificado digital del
 *      contribuyente, y el SII contesta un TOKEN.
 *
 * El token es el que después acompaña cada envío. La gracia del baile es que el
 * contribuyente nunca manda su certificado ni su clave: manda una firma sobre
 * un número que el SII eligió recién, y eso alcanza para probar quién es.
 *
 * TRES COSAS QUE SE AVERIGUARON A GOLPES el 13-08-2026 contra el ambiente de
 * certificación, y que no están en ningún instructivo:
 *
 *   - EL TIPO DE CONTENIDO TIENE QUE SER `application/xml`. Con `text/xml` o
 *     con formulario, el servidor del SII contesta un error de su motor Java
 *     antes de mirar el documento.
 *   - LA RESPUESTA SE LEE EN ISO-8859-1. Leerla como UTF-8 convierte los
 *     acentos de la glosa en basura, y la glosa es justo lo que hay que
 *     mostrarle al dueño.
 *   - LA FIRMA VA SIN PREFIJO. Con `<ds:Signature>` el SII contesta "Error
 *     Interno" para cualquier cosa que se le mande, incluso sin certificado:
 *     se cae antes de mirar nada. Con el espacio de nombres por defecto lee el
 *     certificado y responde de verdad.
 *
 * Y una que conviene saber leer: si el SII contesta que el elemento
 * «Certificate» no existe, NO está diciendo que falte la etiqueta en el XML.
 * Está diciendo que ese certificado no lo conoce. Se comprobó mandándole uno
 * inventado y uno de un servidor web cualquiera: los dos bien formados, los dos
 * con la misma respuesta. Con la etiqueta de verdad vacía, en cambio, contesta
 * otra cosa.
 */

export interface AmbienteDelSii {
  /** Para los mensajes de error, que los va a leer una persona. */
  nombre: string;
  urlSemilla: string;
  urlToken: string;
  /**
   * EL SOBRE NO VA AL MISMO SERVIDOR QUE LA AUTENTICACIÓN, y eso está declarado
   * así en la especificación del SII, no es un error de copiado. El token se
   * pide en un host y se usa en otro.
   *
   * Es la trampa más cara de diagnosticar de todo el canal: si el sobre se manda
   * al servidor de la autenticación, el error no dice "servidor equivocado" y
   * todo lo demás está bien.
   */
  urlEnvio: string;
  /** Y la consulta vuelve al host de la autenticación, no al del envío. */
  urlConsulta: string;
}

/** Donde se prueba. Los documentos que se emiten acá no valen. */
export const CERTIFICACION: AmbienteDelSii = {
  nombre: 'certificación',
  urlSemilla: 'https://apicert.sii.cl/recursos/v1/boleta.electronica.semilla',
  urlToken: 'https://apicert.sii.cl/recursos/v1/boleta.electronica.token',
  urlEnvio: 'https://pangal.sii.cl/recursos/v1/boleta.electronica.envio',
  urlConsulta: 'https://apicert.sii.cl/recursos/v1/boleta.electronica.envio',
};

/** Donde se emite de verdad. */
export const PRODUCCION: AmbienteDelSii = {
  nombre: 'producción',
  urlSemilla: 'https://api.sii.cl/recursos/v1/boleta.electronica.semilla',
  urlToken: 'https://api.sii.cl/recursos/v1/boleta.electronica.token',
  urlEnvio: 'https://rahue.sii.cl/recursos/v1/boleta.electronica.envio',
  urlConsulta: 'https://api.sii.cl/recursos/v1/boleta.electronica.envio',
};

/**
 * A QUÉ SII HAY QUE HABLARLE, decidido por el ambiente del dominio y no por
 * una constante elegida a mano en cada llamada.
 *
 * El dominio ya sabe distinguir los dos mundos, y sabe por qué importa: los
 * folios de uno no sirven en el otro. Tener acá una segunda noción de ambiente,
 * en paralelo y sin relación, es exactamente por donde se cuela el error que
 * ese value object existe para impedir: un CAF de pruebas emitiendo contra el
 * SII de verdad, o al revés.
 *
 * Por eso hay una sola forma de elegir servidor, y sale del CAF que se está
 * usando.
 */
export function servidorDelSii(ambiente: AmbienteSii): AmbienteDelSii {
  return ambiente.esProduccion() ? PRODUCCION : CERTIFICACION;
}

const ESPERA_MAXIMA = 30_000;

/** El documento firmado que se canjea por un token. */
export function construirCanjeDeSemilla(
  semilla: string,
  credenciales: CredencialesDeFirma,
): string {
  const documento = `<getToken><item><Semilla>${semilla}</Semilla></item></getToken>`;
  // La firma va DENTRO del documento que firma, así que es la envolvente y no
  // la del DTE. Ver `firmarEnvolviendo` para la diferencia.
  return documento.replace('</getToken>', `${firmarEnvolviendo(documento, credenciales)}</getToken>`);
}

/**
 * Los dos canales del SII contestan la semilla y el token con el mismo XML
 * adentro, aunque uno lo entregue como respuesta HTTP y el otro envuelto en un
 * sobre SOAP. Por eso estas dos funciones piden lo mínimo del ambiente: el
 * nombre, que es solo para el mensaje de error, y así las usan los dos.
 */
export function leerSemilla(respuesta: string, ambiente: { nombre: string }): string {
  const semilla = entre(respuesta, 'SEMILLA');
  if (!semilla) {
    throw rechazo(ambiente, 'al pedir la semilla', respuesta);
  }
  return semilla;
}

export function leerToken(respuesta: string, ambiente: { nombre: string }): string {
  const token = entre(respuesta, 'TOKEN');
  if (!token) {
    throw rechazo(ambiente, 'al canjear la semilla por un token', respuesta);
  }
  return token;
}

/**
 * El token que acompaña a cada envío.
 *
 * NO SE GUARDA ACÁ A PROPÓSITO. El token dura un rato y conviene reusarlo, pero
 * quién lo guarda y por cuánto es una decisión de más arriba: en un sistema
 * multiempresa hay un token POR CONTRIBUYENTE, y confundirlos sería mandar los
 * documentos de uno con la identidad de otro.
 *
 * EL AMBIENTE NO TIENE VALOR POR DEFECTO, igual que en el dominio: adivinarlo
 * es elegir por el comerciante entre emitir de mentira y emitir de verdad, y
 * las dos equivocaciones son caras.
 */
export async function obtenerToken(
  credenciales: CredencialesDeFirma,
  ambiente: AmbienteDelSii,
): Promise<string> {
  const semilla = leerSemilla(await pedir(ambiente.urlSemilla, null, ambiente), ambiente);
  const canje = construirCanjeDeSemilla(semilla, credenciales);
  return leerToken(await pedir(ambiente.urlToken, canje, ambiente), ambiente);
}

async function pedir(url: string, cuerpo: string | null, ambiente: AmbienteDelSii): Promise<string> {
  let respuesta: Response;
  try {
    respuesta = await fetch(url, {
      method: cuerpo === null ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/xml', Accept: 'application/xml' },
      ...(cuerpo === null ? {} : { body: cuerpo }),
      signal: AbortSignal.timeout(ESPERA_MAXIMA),
    });
  } catch (error) {
    // UN CERTIFICADO TLS QUE NO VALIDA O UNA DIRECCIÓN QUE NO EXISTE no se
    // arreglan esperando (R2.3): es rechazo, suma intento y avisa.
    const deConfiguracion = motivoDeConfiguracion(error);
    if (deConfiguracion !== null) {
      throw new EnvioRechazadoPorElSiiException(`al identificarse en ${ambiente.nombre}`, deConfiguracion);
    }
    // Se cayó la red o venció la espera. El SII no dijo nada, así que no hay
    // motivo que mostrar y hay que decir eso mismo. Y no es un rechazo: con
    // el token no sale ningún documento, así que el SII no está disponible
    // (R1.1 del repaso fiscal).
    throw new SiiNoDisponibleException(
      `al identificarse en ${ambiente.nombre}`,
      error instanceof Error ? error.message : 'no se pudo conectar',
    );
  }

  // ISO-8859-1, no UTF-8: si no, los acentos de la glosa llegan rotos.
  const texto = Buffer.from(await respuesta.arrayBuffer()).toString('latin1');

  // Un 5xx al pedir la semilla o el token es el SII caído, no un "no" suyo.
  // SALVO QUE TRAIGA SU ESTADO O SU GLOSA (R2.3 del repaso fiscal): entonces
  // el SII contestó y dijo qué está mal, y eso es un rechazo que suma intento.
  if (respuesta.status >= 500 && traeRespuestaDelSii(texto)) {
    throw rechazo(ambiente, 'al identificarse', texto);
  }
  if (respuesta.status >= 500) {
    throw new SiiNoDisponibleException(`al identificarse en ${ambiente.nombre}`, `el SII contestó ${respuesta.status}`);
  }
  return texto;
}

/**
 * El SII contesta HTTP 200 aunque haya rechazado, con el detalle adentro del
 * XML. Mirar el código HTTP no sirve de nada; hay que mirar la glosa.
 */
export function rechazo(
  ambiente: { nombre: string },
  paso: string,
  respuesta: string,
): EnvioRechazadoPorElSiiException {
  const glosa = entre(respuesta, 'GLOSA');
  return new EnvioRechazadoPorElSiiException(
    `${paso} en ${ambiente.nombre}`,
    glosa ? motivoDelSii(glosa) : motivoDelSii(respuesta),
  );
}

/** ¿La respuesta trae el ESTADO o la GLOSA del SII? Entonces el SII contestó, aunque sea con un 5xx. */
export function traeRespuestaDelSii(texto: string): boolean {
  return entre(texto, 'ESTADO') !== null || entre(texto, 'GLOSA') !== null;
}

function entre(xml: string, etiqueta: string): string | null {
  // La etiqueta puede venir con prefijo (`<SII:GLOSA>`), así que se busca por
  // el nombre y no por la etiqueta completa.
  const encontrado = xml.match(new RegExp(`<(?:\\w+:)?${etiqueta}>([\\s\\S]*?)</(?:\\w+:)?${etiqueta}>`));
  return encontrado?.[1].trim() || null;
}
