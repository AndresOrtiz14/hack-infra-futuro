import { EnvioRechazadoPorElSiiException, SiiNoDisponibleException } from '../../../fiscal.exceptions';
import { AmbienteSii } from '../../../domain/value-objects/ambiente-sii.vo';
import { construirCanjeDeSemilla, leerSemilla, leerToken, rechazo, traeRespuestaDelSii } from './autenticacion-sii';
import { motivoDeConfiguracion } from './corte-del-envio';
import { type CredencialesDeFirma } from './xmldsig.firmador';

/**
 * ENTRAR AL SII POR LA OTRA PUERTA.
 *
 * El SII tiene dos puertas que no se hablan entre sí. La nueva, de boleta, es
 * REST y contesta JSON. La vieja, de factura, es SOAP y contesta XML dentro de
 * XML. Y el instructivo lo dice sin vueltas: **el token de una NO sirve en la
 * otra**.
 *
 * Esto existe porque el reporte diario de folios, que es de BOLETAS, viaja por
 * la puerta de FACTURA. Suena a error de diseño del SII y probablemente lo sea,
 * pero es lo que hay: sin este token no se puede mandar el reporte, y sin el
 * reporte no hay certificación aunque las boletas salgan perfectas.
 *
 * EL BAILE ES EL MISMO que en la puerta nueva: se pide una semilla, se devuelve
 * firmada, y el SII contesta un token. Tanto que el documento que se firma es
 * exactamente el mismo, así que se reusa el de la otra puerta. Lo único que
 * cambia es el envoltorio y cómo se lee la respuesta.
 *
 * TRANSCRITO DE LOS WSDL REALES el 13-08-2026, no de un ejemplo de internet:
 *
 *   - el espacio de nombres de las dos operaciones es `http://DefaultNamespace`,
 *     que parece un descuido de quien lo publicó pero es el que hay que usar,
 *   - `getSeed` no lleva parámetros y `getToken` lleva uno solo, llamado
 *     `pszXml`, que es el documento firmado ENTERO metido como texto: o sea va
 *     escapado, con sus `&lt;` y sus `&quot;`,
 *   - la respuesta es un texto que adentro trae otro XML, también escapado. Hay
 *     que desescapar y volver a leer.
 *
 * Verificado contra el ambiente de certificación el 13-08-2026: `getSeed`
 * contesta una semilla de verdad, y no pide certificado ni nada. Es la mitad de
 * este archivo probada contra el SII antes de tener un cliente.
 *
 * Y una diferencia con la otra puerta que muerde: acá la respuesta viene en
 * UTF-8 y allá en ISO-8859-1. Está confirmado por la cabecera que manda el
 * propio servidor, no supuesto.
 */

export interface AmbienteDeFactura {
  /** Para los mensajes de error, que los va a leer una persona. */
  nombre: string;
  urlSemilla: string;
  urlToken: string;
  /** Por acá sube el reporte diario de folios. Es el upload clásico del SII. */
  urlUpload: string;
  /** Y por acá se consulta cómo le fue. También SOAP. */
  urlEstadoDelEnvio: string;
  /** Y por acá se pregunta por UN documento (QueryEstDte). También SOAP. */
  urlEstadoDelDocumento: string;
}

/** Donde se prueba. Lo que se manda acá no vale para el SII. */
export const CERTIFICACION_FACTURA: AmbienteDeFactura = {
  nombre: 'certificación',
  urlSemilla: 'https://maullin.sii.cl/DTEWS/CrSeed.jws',
  urlToken: 'https://maullin.sii.cl/DTEWS/GetTokenFromSeed.jws',
  urlUpload: 'https://maullin.sii.cl/cgi_dte/UPL/DTEUpload',
  urlEstadoDelEnvio: 'https://maullin.sii.cl/DTEWS/QueryEstUp.jws',
  urlEstadoDelDocumento: 'https://maullin.sii.cl/DTEWS/QueryEstDte.jws',
};

/** Donde cuenta de verdad. */
export const PRODUCCION_FACTURA: AmbienteDeFactura = {
  nombre: 'producción',
  urlSemilla: 'https://palena.sii.cl/DTEWS/CrSeed.jws',
  urlToken: 'https://palena.sii.cl/DTEWS/GetTokenFromSeed.jws',
  urlUpload: 'https://palena.sii.cl/cgi_dte/UPL/DTEUpload',
  urlEstadoDelEnvio: 'https://palena.sii.cl/DTEWS/QueryEstUp.jws',
  urlEstadoDelDocumento: 'https://palena.sii.cl/DTEWS/QueryEstDte.jws',
};

/**
 * Mismo criterio que en la otra puerta: el servidor sale del ambiente del
 * dominio y no de una constante elegida a mano, porque mezclar los dos mundos
 * es de las equivocaciones caras.
 */
export function servidorDeFactura(ambiente: AmbienteSii): AmbienteDeFactura {
  return ambiente.esProduccion() ? PRODUCCION_FACTURA : CERTIFICACION_FACTURA;
}

const ESPERA_MAXIMA = 30_000;

/**
 * El `User-Agent` no es cosmético en esta puerta.
 *
 * Literal del SII: "El parámetro (PROG 1.0) permitirá que el formato de salida
 * sea en un XML". Sin eso contesta HTML, y el parser encuentra una página web
 * donde esperaba una respuesta.
 */
export const AGENTE_DEL_SII = 'Mozilla/4.0 (compatible; PROG 1.0; Windows NT 5.0; YComp 5.0.2.4)';

const SOBRE = 'http://schemas.xmlsoap.org/soap/envelope/';

/** El pedido de semilla, que no lleva parámetros ni identificación. */
export function construirSobreDeSemilla(): string {
  return sobreSoap('<def:getSeed/>');
}

/** El canje, con el documento firmado adentro como texto escapado. */
export function construirSobreDeToken(canjeFirmado: string): string {
  return sobreSoap(`<def:getToken><pszXml>${escapar(canjeFirmado)}</pszXml></def:getToken>`);
}

/**
 * Saca de la respuesta SOAP el texto que devolvió la operación, ya desescapado.
 *
 * El nombre de la parte sale del WSDL: `getSeedReturn` y `getTokenReturn`. Y hay
 * que tolerar el prefijo y los atributos, porque el SII contesta
 * `<ns1:getSeedReturn xsi:type="xsd:string">`.
 */
export function leerParteDelSobre(sobre: string, parte: string): string | null {
  const encontrado = sobre.match(
    new RegExp(`<(?:\\w+:)?${parte}[^>]*>([\\s\\S]*?)</(?:\\w+:)?${parte}>`),
  );
  return encontrado ? desescapar(encontrado[1]) : null;
}

/**
 * El token de la puerta de factura.
 *
 * NO SE GUARDA ACÁ, por lo mismo que el otro: hay un token por contribuyente y
 * confundirlos sería mandar el reporte de uno con la identidad de otro. Y ojo
 * con guardarlos juntos: el de esta puerta y el de la otra no son
 * intercambiables, así que tampoco pueden compartir casillero.
 */
export async function obtenerTokenDeFactura(
  credenciales: CredencialesDeFirma,
  ambiente: AmbienteDeFactura,
): Promise<string> {
  const respuestaSemilla = await pedir(ambiente.urlSemilla, construirSobreDeSemilla(), ambiente);
  const semilla = leerSemilla(
    leerParteDelSobre(respuestaSemilla, 'getSeedReturn') ?? respuestaSemilla,
    ambiente,
  );

  const canje = construirCanjeDeSemilla(semilla, credenciales);
  const respuestaToken = await pedir(ambiente.urlToken, construirSobreDeToken(canje), ambiente);

  return leerToken(
    leerParteDelSobre(respuestaToken, 'getTokenReturn') ?? respuestaToken,
    ambiente,
  );
}

async function pedir(url: string, cuerpo: string, ambiente: AmbienteDeFactura): Promise<string> {
  let respuesta: Response;
  try {
    respuesta = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/xml; charset=utf-8',
        // Vacío, pero tiene que ir: así lo declara el WSDL y hay servidores
        // SOAP que sin la cabecera contestan un error de protocolo.
        SOAPAction: '""',
        'User-Agent': AGENTE_DEL_SII,
      },
      body: cuerpo,
      signal: AbortSignal.timeout(ESPERA_MAXIMA),
    });
  } catch (error) {
    // Un certificado TLS que no valida o una dirección que no existe no es
    // una caída: es rechazo, con el motivo (R2.3).
    const deConfiguracion = motivoDeConfiguracion(error);
    if (deConfiguracion !== null) {
      throw new EnvioRechazadoPorElSiiException(
        `al identificarse en ${ambiente.nombre} por el canal de factura`,
        deConfiguracion,
      );
    }
    // La red se cayó antes del token: no salió ningún documento (R1.1).
    throw new SiiNoDisponibleException(
      `al identificarse en ${ambiente.nombre} por el canal de factura`,
      error instanceof Error ? error.message : 'no se pudo conectar',
    );
  }

  const texto = Buffer.from(await respuesta.arrayBuffer()).toString('utf8');

  // EL SII SE CAE SEGUIDO, Y CUANDO SE CAE CONTESTA UNA PÁGINA WEB.
  //
  // Visto el 13-08-2026: dos pedidos de semilla seguidos y el segundo volvió con
  // un 503 en HTML. Sin esto, esa página entera terminaba mostrándose como si
  // fuera el motivo del rechazo, y el dueño del negocio leía que su documento
  // fue rechazado cuando en realidad el SII no contestó.
  // Un Fault no es un rechazo del SII: es que el sobre estaba mal armado. Vale
  // la pena distinguirlo, porque el arreglo es de este archivo y no del
  // certificado del cliente.
  // SE MIRA ANTES QUE EL CÓDIGO HTTP (R2.3 del repaso fiscal): por norma SOAP
  // el Fault llega con un 500, y se leía como "el SII está caído": se
  // reintentaba sin fin y el aviso decía que no había nada que hacer.
  const falla = texto.match(/<faultstring[^>]*>([\s\S]*?)<\/faultstring>/);
  if (falla) {
    throw rechazo(ambiente, 'al hablarle al canal de factura', desescapar(falla[1]));
  }

  if (!respuesta.ok || esPaginaWeb(texto)) {
    const paso = `al hablarle al canal de factura en ${ambiente.nombre}`;
    // Con su ESTADO o su GLOSA, el SII contestó y dijo qué está mal (R2.3).
    // Dentro del sobre SOAP la respuesta viaja escapada.
    const legible = desescapar(texto);
    if (!esPaginaWeb(texto) && traeRespuestaDelSii(legible)) {
      throw rechazo(ambiente, 'al hablarle al canal de factura', legible);
    }
    // Un 5xx o la página web con un 2xx es el SII caído o su portero: no es
    // un rechazo (R1.1).
    if (respuesta.status >= 500 || respuesta.ok) {
      throw new SiiNoDisponibleException(
        paso,
        `el SII contestó ${respuesta.status} y una página web en vez de XML: está caído o pidiendo un respiro. Conviene reintentar más tarde`,
      );
    }
    // Un 4xx (un 403 en HTML, por ejemplo) es un "no" que no se arregla
    // esperando (R2.3).
    throw new EnvioRechazadoPorElSiiException(
      paso,
      `el SII contestó ${respuesta.status} y no aceptó la conexión. Revisa la configuración de la conexión con el SII`,
    );
  }

  return texto;
}

/** Una respuesta que empieza con HTML no es del servicio, es de su portero. */
export function esPaginaWeb(texto: string): boolean {
  const empieza = texto.trimStart().slice(0, 40).toUpperCase();
  return empieza.startsWith('<!DOCTYPE HTML') || empieza.startsWith('<HTML');
}

function sobreSoap(cuerpo: string): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    `<soapenv:Envelope xmlns:soapenv="${SOBRE}" xmlns:def="http://DefaultNamespace">` +
    `<soapenv:Body>${cuerpo}</soapenv:Body>` +
    '</soapenv:Envelope>'
  );
}

function escapar(texto: string): string {
  return texto
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function desescapar(texto: string): string {
  return texto
    // El SII manda los saltos de línea como `&#xd;`, así que hay que entender
    // también las entidades numéricas y no solo las cinco con nombre.
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    // El de la ampersand va último, o desarma los que acaba de escribir.
    .replace(/&amp;/g, '&');
}
