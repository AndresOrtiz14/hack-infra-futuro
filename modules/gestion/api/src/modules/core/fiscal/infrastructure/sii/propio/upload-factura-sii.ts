import {
  EnvioRechazadoPorElSiiException,
  EnvioSinRespuestaDelSiiException,
  SiiNoDisponibleException,
} from '../../../fiscal.exceptions';
import { motivoDeConfiguracion, pudoHaberLlegado } from './corte-del-envio';
import {
  AGENTE_DEL_SII,
  desescapar,
  esPaginaWeb,
  leerParteDelSobre,
  type AmbienteDeFactura,
} from './autenticacion-factura-sii';
import { armarMultipart, type CuerpoMultipart } from './multipart-del-sii';

/**
 * SUBIR EL REPORTE DIARIO, Y PREGUNTAR CÓMO LE FUE.
 *
 * Es la última pieza del canal viejo: acá se manda el archivo y acá se consulta
 * el resultado. Son dos protocolos distintos para lo mismo, porque el SII nunca
 * los unificó: el envío es un formulario web de los de antes, y la consulta es
 * SOAP.
 *
 * LO QUE HAY QUE SABER ANTES DE TOCAR ESTO:
 *
 *  - **El SII contesta HTTP 200 aunque haya rechazado.** El resultado está en el
 *    `<STATUS>` del XML, no en el código HTTP. Mirar el HTTP no sirve de nada.
 *  - **Solo con STATUS 0 hay número de seguimiento.** Cualquier otro valor
 *    significa que el archivo no entró, y el número no existe.
 *  - **Este número de seguimiento tiene 10 dígitos y el del canal de boleta 15.**
 *    Son espacios distintos. Guardarlos en la misma columna con el mismo
 *    significado termina, tarde o temprano, en informar el número equivocado al
 *    pedir la revisión, y ahí se pierde la revisión entera.
 *  - **El `User-Agent` decide el formato de la respuesta.** Sin el `PROG 1.0`
 *    que ya vive en la autenticación, el SII contesta una página web.
 *  - **El archivo viaja en ISO-8859-1**, que es como se firmó. Mandarlo en UTF-8
 *    invalida la firma sin que el error lo diga.
 *
 * Los nombres de los parámetros de la consulta salen del WSDL y están probados
 * contra certificación el 13-08-2026: con un token inventado, el SII contesta
 * "TOKEN NO EXISTE", o sea leyó los parámetros. Con otros nombres no los lee y
 * el error no se parece en nada al problema.
 */

/** Lo que el SII contesta al recibir el archivo. */
export interface RecepcionDelSii {
  status: number;
  /** Solo existe con STATUS 0. Diez dígitos, se guarda como texto. */
  trackId: string | null;
  /** Con STATUS 7 el SII dice qué parte del esquema no le gustó. */
  detalle: string | null;
}

/** Lo que el SII contesta al preguntarle cómo le fue al envío. */
export interface EstadoDelEnvio {
  /** EPR es el único terminal bueno. Ver `LOS_ESTADOS`. */
  estado: string;
  glosa: string | null;
  trackId: string | null;
  informados: number | null;
  aceptados: number | null;
  rechazados: number | null;
  reparos: number | null;
  /**
   * Un renglón por cada `<RESP_BODY>`, que el SII manda uno por tipo de
   * documento del sobre (F4.2 del 01-12). Los totales de arriba son su suma.
   * `tipo` en null si el bloque no trae `TIPO_DOCTO`.
   */
  porTipo: { tipo: number | null; informados: number; aceptados: number; rechazados: number; reparos: number }[];
}

/** Qué significa cada estado del envío, para poder mostrarlo y para decidir. */
export const LOS_ESTADOS: Record<string, string> = {
  SOK: 'el esquema del archivo está bien',
  CRT: 'la carátula está bien',
  FOK: 'la firma está bien',
  PDR: 'el SII todavía lo está procesando',
  EPR: 'el SII terminó de procesarlo',
  RSC: 'rechazado: el esquema del archivo está mal',
  RCT: 'rechazado: la carátula está mal',
  RFR: 'rechazado: la firma está mal',
  // Los cuatro de abajo salieron emitiendo de verdad contra certificación el
  // 10 y 11-09-2026. Los tres primeros con la glosa que contestó el propio SII;
  // el `-11` vino sin glosa, así que se describe por dónde apareció: entre el
  // upload y el resultado, o sea todavía procesando.
  RPR: 'aceptado con reparos: entró, pero el SII tiene algo que observar',
  RCH: 'rechazado por errores en la información',
  '-11': 'el SII todavía no tiene el resultado',
  '106': 'el RUT que firma no tiene permiso de envío por esta empresa',
};

/**
 * Los estados en los que el SII YA CONTESTÓ que no.
 *
 * Existe porque faltaba `RCH` donde se decidía si un envío había terminado, y
 * `RCH` es el rechazo más común: "rechazado por errores en la información". Sin
 * él, un documento que el SII ya rechazó quedaba como "en proceso", se
 * reagendaba hasta agotar los reintentos y terminaba en revisión manual. El
 * comerciante nunca se enteraba de que su boleta no había entrado.
 */
export const ESTADOS_DE_RECHAZO = ['RCH', 'RSC', 'RCT', 'RFR'];

const LOS_MOTIVOS: Record<number, string> = {
  0: 'el archivo entró',
  1: 'quien firma no tiene permiso para enviar por esta empresa',
  2: 'el archivo pesa más de lo permitido',
  3: 'el archivo llegó cortado',
  5: 'no está autenticado: el token no sirve o venció',
  6: 'la empresa no está autorizada a enviar archivos',
  7: 'el esquema del archivo es inválido',
  8: 'la firma del documento es inválida',
  9: 'el sistema del SII está bloqueado',
  // Salió el 09-09-2026 al reenviar un archivo idéntico: "Archivo ya fue
  // enviado 2 veces... Debe esperar 900 segundos antes de reintentar". El
  // detalle con los segundos viene en `<ERROR>` y se muestra al lado.
  99: 'el mismo archivo ya se envió y el SII pide esperar antes de reintentar',
};

/**
 * Los dos que importan de verdad para saber si el problema es nuestro.
 *
 * Si el SII contesta 1 o 6, el archivo puede estar perfecto: lo que falta es que
 * el contribuyente esté habilitado en este canal. Es un trámite, no código, y
 * conviene que el mensaje lo diga en vez de mandar a revisar el XML.
 */
export function esProblemaDeHabilitacion(status: number): boolean {
  return status === 1 || status === 6;
}

/**
 * NO INVENTAR UNA CAUSA QUE NO SE SABE.
 *
 * Antes, cualquier código no listado salía como "error interno del SII". Eso es
 * una afirmación sobre de quién es el problema, y suele ser falsa: el 99, por
 * ejemplo, es el propio SII pidiendo esperar. Mandaba a buscar del lado
 * equivocado. Ahora el desconocido se declara desconocido y el detalle que
 * viene en la respuesta queda al lado.
 */
export function motivoDelStatus(status: number): string {
  return LOS_MOTIVOS[status] ?? `el SII contestó el código ${status}, que no sabemos traducir`;
}

/** Lee la respuesta del upload. */
export function leerRecepcion(xml: string): RecepcionDelSii {
  const status = Number(entre(xml, 'STATUS') ?? NaN);

  return {
    status,
    trackId: status === 0 ? entre(xml, 'TRACKID') : null,
    detalle: entre(xml, 'ERROR'),
  };
}

/**
 * Lee la respuesta de la consulta, que viene con XML adentro de XML.
 *
 * UN `<RESP_BODY>` POR TIPO DE DOCUMENTO (F4.2 del 01-12). Un sobre con una
 * factura y una nota de crédito trae dos bloques, y antes se leía solo el
 * primero: con la 33 aceptada y la 61 rechazada, el sobre entero quedaba
 * aceptado. Ahora se suman todos, y cada uno queda en `porTipo`.
 */
export function leerEstadoDelEnvio(sobre: string): EstadoDelEnvio {
  const adentro = leerParteDelSobre(sobre, 'getEstUpReturn') ?? sobre;
  const numero = (bloque: string, etiqueta: string) => {
    const valor = entre(bloque, etiqueta);
    return valor === null ? null : Number(valor);
  };
  const porTipo = todos(adentro, 'RESP_BODY').map((bloque) => ({
    tipo: numero(bloque, 'TIPO_DOCTO'),
    informados: numero(bloque, 'INFORMADOS') ?? 0,
    aceptados: numero(bloque, 'ACEPTADOS') ?? 0,
    rechazados: numero(bloque, 'RECHAZADOS') ?? 0,
    reparos: numero(bloque, 'REPAROS') ?? 0,
  }));
  const suma = (campo: 'informados' | 'aceptados' | 'rechazados' | 'reparos') =>
    porTipo.length === 0 ? numero(adentro, campo.toUpperCase()) : porTipo.reduce((total, linea) => total + linea[campo], 0);

  return {
    estado: entre(adentro, 'ESTADO') ?? '',
    glosa: entre(adentro, 'GLOSA'),
    trackId: entre(adentro, 'TRACKID'),
    informados: suma('informados'),
    aceptados: suma('aceptados'),
    rechazados: suma('rechazados'),
    reparos: suma('reparos'),
    porTipo,
  };
}

/**
 * El sobre de la consulta.
 *
 * Los nombres de los parámetros son los del WSDL: `RutCompania`, `DvCompania`,
 * `TrackId` y `Token`. Los que circulan por ahí como `<Rut>` y `<Dv>` no los lee.
 */
export function construirSobreDeEstado(rutEmpresa: string, trackId: string, token: string): string {
  const [rut, dv] = partirRut(rutEmpresa);

  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"' +
    ' xmlns:def="http://DefaultNamespace"><soapenv:Body><def:getEstUp>' +
    `<RutCompania>${rut}</RutCompania>` +
    `<DvCompania>${dv}</DvCompania>` +
    `<TrackId>${trackId}</TrackId>` +
    `<Token>${token}</Token>` +
    '</def:getEstUp></soapenv:Body></soapenv:Envelope>'
  );
}

/**
 * Sube el archivo y devuelve el número de seguimiento.
 *
 * @param rutEmpresa el contribuyente que reporta, con guion y DV
 * @param rutFirmante el dueño del certificado, que casi nunca es el mismo
 */
export async function subirArchivoAlSii(
  archivo: { nombre: string; xml: string },
  identidad: { rutEmpresa: string; rutFirmante: string },
  token: string,
  ambiente: AmbienteDeFactura,
): Promise<string> {
  const [rutEmpresa, dvEmpresa] = partirRut(identidad.rutEmpresa);
  const [rutFirmante, dvFirmante] = partirRut(identidad.rutFirmante);

  // En ISO-8859-1, que es como se firmó. Y el campo se llama `archivo`, en
  // minúscula, tal cual: el SII no lo busca por posición.
  const formulario = armarMultipart(
    {
      rutSender: rutFirmante,
      dvSender: dvFirmante,
      rutCompany: rutEmpresa,
      dvCompany: dvEmpresa,
    },
    {
      campo: 'archivo',
      nombre: archivo.nombre,
      bytes: Buffer.from(archivo.xml, 'latin1'),
      tipo: 'text/xml',
    },
  );

  const respuesta = await pedir(ambiente.urlUpload, formulario, token, ambiente);
  const recepcion = leerRecepcion(respuesta);

  // Sin un STATUS que se pueda leer, o con STATUS 0 y sin número, el archivo
  // pudo haber entrado: no se sabe, y ante la duda no se reenvía. Solo un
  // STATUS distinto de 0 es el SII diciendo que no lo tomó.
  if (Number.isNaN(recepcion.status) || (recepcion.status === 0 && !recepcion.trackId)) {
    throw new EnvioSinRespuestaDelSiiException(
      `al subir ${archivo.nombre} a ${ambiente.nombre}`,
      `la respuesta no trae ${Number.isNaN(recepcion.status) ? 'un STATUS' : 'número de seguimiento'}: ${respuesta.slice(0, 300)}`,
    );
  }

  if (recepcion.status !== 0 || !recepcion.trackId) {
    throw new EnvioRechazadoPorElSiiException(
      `al subir ${archivo.nombre} a ${ambiente.nombre}`,
      [
        motivoDelStatus(recepcion.status),
        recepcion.detalle,
        esProblemaDeHabilitacion(recepcion.status)
          ? 'esto no se arregla con código: hay que habilitar a la empresa en el SII'
          : null,
      ]
        .filter(Boolean)
        .join('. '),
    );
  }

  return recepcion.trackId;
}

/** Pregunta cómo le fue a un envío. */
export async function consultarEstadoDelEnvio(
  rutEmpresa: string,
  trackId: string,
  token: string,
  ambiente: AmbienteDeFactura,
): Promise<EstadoDelEnvio> {
  const sobre = construirSobreDeEstado(rutEmpresa, trackId, token);
  return leerEstadoDelEnvio(await pedir(ambiente.urlEstadoDelEnvio, sobre, token, ambiente));
}

const ESPERA_MAXIMA = 60_000;

/** El cliente HTTP del canal de factura. Lo usa también la consulta por documento. */
export async function pedir(
  url: string,
  cuerpo: CuerpoMultipart | string,
  token: string,
  ambiente: AmbienteDeFactura,
): Promise<string> {
  let respuesta: Response;
  let crudo: Buffer;
  try {
    respuesta = await fetch(url, {
      method: 'POST',
      headers: {
        // El token va en una cookie, no en Authorization. Es de otra época.
        Cookie: `TOKEN=${token}`,
        'User-Agent': AGENTE_DEL_SII,
        'Accept-Language': 'es-cl',
        'Cache-Control': 'no-cache',
        // El Content-Type del multipart se pone A MANO, con nuestro separador:
        // ver `multipart-del-sii.ts` para por qué no se deja que lo arme fetch.
        ...(typeof cuerpo === 'string'
          ? { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: '""' }
          : { 'Content-Type': cuerpo.contentType }),
      },
      body: typeof cuerpo === 'string' ? cuerpo : cuerpo.bytes,
      signal: AbortSignal.timeout(ESPERA_MAXIMA),
    });
    // El cuerpo se lee adentro: un corte después de las cabeceras es tan "sin
    // respuesta" como no recibir nada.
    crudo = Buffer.from(await respuesta.arrayBuffer());
  } catch (error) {
    const detalle = error instanceof Error ? error.message : 'no se pudo conectar';
    // Igual que en boleta: el archivo ya subiendo y sin respuesta puede estar
    // recibido. Solo el upload (multipart) queda en duda; la consulta SOAP no
    // manda ningún documento.
    if (typeof cuerpo !== 'string' && pudoHaberLlegado(error)) {
      throw new EnvioSinRespuestaDelSiiException(`al subir el sobre en ${ambiente.nombre}`, detalle);
    }
    // Un certificado TLS que no valida o una dirección que no existe no es
    // una caída: es rechazo, con el motivo (R2.3).
    const deConfiguracion = motivoDeConfiguracion(error);
    if (deConfiguracion !== null) {
      throw new EnvioRechazadoPorElSiiException(`al hablarle al canal de factura en ${ambiente.nombre}`, deConfiguracion);
    }
    // Sin conexión no salió nada: el SII no está disponible (R1.1), no rechazó.
    throw new SiiNoDisponibleException(`al hablarle al canal de factura en ${ambiente.nombre}`, detalle);
  }

  const texto = decodificar(crudo);

  if (!respuesta.ok || esPaginaWeb(texto)) {
    // Un 5xx o una página web después de subir no dice que el archivo no
    // entró: el balanceador del SII pudo haberlo pasado antes de caerse. Solo
    // un 4xx es el SII diciendo que no lo tomó.
    if (typeof cuerpo !== 'string' && !(respuesta.status >= 400 && respuesta.status < 500)) {
      throw new EnvioSinRespuestaDelSiiException(
        `al subir el sobre en ${ambiente.nombre}`,
        `el SII contestó ${respuesta.status}: ${texto.slice(0, 300)}`,
      );
    }
    throw new EnvioRechazadoPorElSiiException(
      `al hablarle al canal de factura en ${ambiente.nombre}`,
      `el SII contestó ${respuesta.status} y una página web en vez de XML: está caído o pidiendo un respiro. Conviene reintentar más tarde`,
    );
  }

  return texto;
}

/**
 * QUÉ CODIFICACIÓN USAR NO SE ADIVINA: LO DICE EL PROPIO ARCHIVO.
 *
 * Este canal es viejo y contesta ISO-8859-1 en el upload, pero UTF-8 en la
 * consulta SOAP. Elegir una y dejarla fija rompe los acentos de la mitad de las
 * respuestas, y los acentos están justo en la glosa, que es lo que se le muestra
 * al dueño del negocio.
 */
export function decodificar(bytes: Buffer): string {
  const declaracion = bytes.subarray(0, 120).toString('latin1');
  const esUtf8 = /encoding\s*=\s*["']utf-8["']/i.test(declaracion);
  return bytes.toString(esUtf8 ? 'utf8' : 'latin1');
}

/** '76881221-7' se manda partido: el número por un lado y el dígito por otro. */
export function partirRut(rut: string): [string, string] {
  const partes = rut.trim().toUpperCase().split('-');
  if (partes.length !== 2 || !/^\d{1,8}$/.test(partes[0]) || !/^[\dK]$/.test(partes[1])) {
    throw new EnvioRechazadoPorElSiiException(
      'al armar el envío',
      `el RUT "${rut}" tiene que ir sin puntos, con guion y con la K en mayúscula`,
    );
  }
  return [partes[0], partes[1]];
}

/** Lo de adentro de CADA aparición de la etiqueta, no solo de la primera. */
function todos(xml: string, etiqueta: string): string[] {
  const patron = new RegExp(`<(?:\\w+:)?${etiqueta}>([\\s\\S]*?)</(?:\\w+:)?${etiqueta}>`, 'g');
  return [...xml.matchAll(patron)].map((encontrado) => encontrado[1]);
}

function entre(xml: string, etiqueta: string): string | null {
  const encontrado = xml.match(
    new RegExp(`<(?:\\w+:)?${etiqueta}>([\\s\\S]*?)</(?:\\w+:)?${etiqueta}>`),
  );
  return encontrado ? desescapar(encontrado[1]).trim() || null : null;
}
