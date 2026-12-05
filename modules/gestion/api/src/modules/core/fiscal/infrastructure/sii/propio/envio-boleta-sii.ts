import {
  EnvioLimitadoPorElSiiException,
  EnvioRechazadoPorElSiiException,
  EnvioSinRespuestaDelSiiException,
  SiiNoDisponibleException,
} from '../../../fiscal.exceptions';
import { type AmbienteDelSii } from './autenticacion-sii';
import { AGENTE_DEL_SII, esPaginaWeb } from './autenticacion-factura-sii';
import { partirRut } from './upload-factura-sii';
import { armarMultipart, type CuerpoMultipart } from './multipart-del-sii';
import { motivoDeConfiguracion, pudoHaberLlegado } from './corte-del-envio';

/**
 * MANDAR LAS BOLETAS, Y PREGUNTAR CÓMO LES FUE.
 *
 * Este es el canal nuevo, el de boleta, que contesta JSON. Todo lo demás del
 * documento ya está hecho: acá solo se empaqueta el sobre y se manda.
 *
 * LAS CUATRO QUE MUERDEN, y las cuatro tienen el mismo síntoma (nada funciona y
 * el error apunta a otro lado):
 *
 *  1. **El sobre NO va al servidor de la autenticación.** El token se pide en
 *     uno y se usa en otro. Está en `AmbienteDelSii`, con su explicación.
 *  2. **El número de seguimiento tiene 15 dígitos.** El del canal viejo tiene
 *     10. No son el mismo número ni viven en el mismo espacio, así que no
 *     comparten columna. Acá se lee del texto crudo, sin pasar por el conversor
 *     de números, para que ni siquiera exista la posibilidad de perder un
 *     dígito.
 *  3. **HTTP 405 no es "método no permitido": es que se pidió demasiado.**
 *     Cualquier cliente HTTP genérico lo va a leer como un error de programación
 *     y va a reintentar al toque, que es exactamente lo que no hay que hacer.
 *  4. **EPR no quiere decir aprobado.** Quiere decir procesado. Un envío
 *     procesado puede traer todas sus boletas rechazadas. Hay que mirar el
 *     detalle, y por eso `terminoBien` existe y `estado === 'EPR'` no alcanza.
 *
 * Y una quinta, chica y venenosa: los dos endpoints devuelven la fecha en
 * formatos distintos. El envío contesta AAAA-MM-DD y la consulta DD/MM/AAAA. Un
 * único parser lee el 03/08 como 8 de marzo sin quejarse nunca.
 */

/** Lo que contesta el SII al recibir el sobre. */
export interface RecepcionDeBoletas {
  /** Quince dígitos. Es texto a propósito. */
  trackId: string;
  estado: string;
  /** En AAAA-MM-DD HH:MM:SS. Ojo, la consulta la devuelve al revés. */
  fechaRecepcion: string | null;
  /** Cuántos segundos pide esperar el SII antes de consultar. */
  esperaSugerida: number | null;
}

/** El estado de una boleta puntual dentro del envío. */
export interface ReparoDelSii {
  /** Vienen en null justo cuando el error es de esquema o de firma. */
  tipo: number | null;
  folio: number | null;
  estado: string;
  descripcion: string;
  errores: { seccion: string; nivel: number; codigo: number; descripcion: string }[];
}

export interface EstadoDelEnvioDeBoletas {
  estado: string;
  /** En DD/MM/AAAA HH:MM:SS. */
  fechaRecepcion: string | null;
  estadistica: { tipo: number; informados: number; aceptados: number; rechazados: number; reparos: number }[];
  reparos: ReparoDelSii[];
}

/**
 * El SII pide esperar diez minutos antes de la primera consulta. No es una
 * sugerencia amable: consultar antes gasta cupo del límite de peticiones sin
 * traer nada nuevo.
 */
export const ESPERA_INICIAL_EN_SEGUNDOS = 600;

const ESPERA_MAXIMA = 60_000;

/** Los estados en los que el SII ya terminó y no vale la pena seguir preguntando. */
const TERMINALES = ['EPR', 'RCH', 'RCO', 'RSC', 'RCT', 'RFR', 'RPT', 'VOF'];

export function yaTermino(estado: string): boolean {
  return TERMINALES.includes(estado);
}

/**
 * Si el envío terminó Y ninguna boleta quedó rechazada.
 *
 * Existe separado de `yaTermino` porque son dos preguntas distintas y confundir-
 * las es lo que hace que un modo de pruebas informe como bueno un envío con
 * boletas rechazadas adentro.
 */
export function terminoBien(consulta: EstadoDelEnvioDeBoletas): boolean {
  return (
    consulta.estado === 'EPR' &&
    consulta.estadistica.every((linea) => linea.rechazados === 0) &&
    consulta.reparos.every((reparo) => reparo.estado !== 'RCH')
  );
}

/** Manda el sobre y devuelve el número de seguimiento. */
export async function enviarSobreDeBoletas(
  sobre: { nombre: string; xml: string },
  identidad: { rutEmpresa: string; rutFirmante: string },
  token: string,
  ambiente: AmbienteDelSii,
): Promise<RecepcionDeBoletas> {
  const [rutEmpresa, dvEmpresa] = partirRut(identidad.rutEmpresa);
  const [rutFirmante, dvFirmante] = partirRut(identidad.rutFirmante);

  // En ISO-8859-1, que es como se firmó: reconvertirlo invalida la firma.
  const formulario = armarMultipart(
    {
      rutSender: rutFirmante,
      dvSender: dvFirmante,
      rutCompany: rutEmpresa,
      dvCompany: dvEmpresa,
    },
    {
      campo: 'archivo',
      nombre: sobre.nombre,
      bytes: Buffer.from(sobre.xml, 'latin1'),
      tipo: 'text/xml',
    },
  );

  const respuesta = await pedir(ambiente.urlEnvio, formulario, token, ambiente);

  return leerRecepcionDeBoletas(respuesta.cuerpo, respuesta.esperaSugerida);
}

/** Pregunta cómo le fue a un envío. Vuelve al host de la autenticación. */
export async function consultarEnvioDeBoletas(
  rutEmpresa: string,
  trackId: string,
  token: string,
  ambiente: AmbienteDelSii,
): Promise<EstadoDelEnvioDeBoletas> {
  const [rut, dv] = partirRut(rutEmpresa);
  const respuesta = await pedir(
    `${ambiente.urlConsulta}/${rut}-${dv}-${trackId}`,
    null,
    token,
    ambiente,
  );

  return leerEstadoDelEnvioDeBoletas(respuesta.cuerpo);
}

export function leerRecepcionDeBoletas(cuerpo: string, esperaSugerida: number | null): RecepcionDeBoletas {
  const datos = jsonDeLaRecepcion(cuerpo);

  // EL NÚMERO SE SACA DEL TEXTO, NO DEL JSON YA CONVERTIDO. Son quince dígitos:
  // hoy entran en un número de JavaScript, pero el SII declara que pueden llegar
  // a más, y el día que eso pase el número se redondea en silencio y se informa
  // un seguimiento que no existe.
  const trackId = cuerpo.match(/"trackid"\s*:\s*"?(\d+)"?/i)?.[1];
  const estado = typeof datos.estado === 'string' ? datos.estado : '';
  if (!trackId) {
    // Solo un estado que no es "recibido" dice que el SII no lo tomó. Sin
    // número y sin estado, o con REC y sin número, no se sabe: queda en duda.
    if (estado && estado !== 'REC') {
      throw new EnvioRechazadoPorElSiiException(
        'al mandar el sobre de boletas',
        `el SII no devolvió número de seguimiento: ${cuerpo.slice(0, 300)}`,
      );
    }
    throw new EnvioSinRespuestaDelSiiException(
      'al mandar el sobre de boletas',
      `el SII no devolvió número de seguimiento: ${cuerpo.slice(0, 300)}`,
    );
  }

  return {
    trackId,
    estado,
    fechaRecepcion: typeof datos.fecha_recepcion === 'string' && datos.fecha_recepcion ? datos.fecha_recepcion : null,
    esperaSugerida,
  };
}

export function leerEstadoDelEnvioDeBoletas(cuerpo: string): EstadoDelEnvioDeBoletas {
  const datos = comoJson(cuerpo);

  return {
    estado: String(datos.estado ?? ''),
    fechaRecepcion: datos.fecha_recepcion ? String(datos.fecha_recepcion) : null,
    estadistica: (datos.estadistica ?? []).map((linea: Record<string, number>) => ({
      tipo: Number(linea.tipo),
      informados: Number(linea.informados ?? 0),
      aceptados: Number(linea.aceptados ?? 0),
      rechazados: Number(linea.rechazados ?? 0),
      reparos: Number(linea.reparos ?? 0),
    })),
    // `tipo` y `folio` pueden venir en null, y vienen en null justo cuando el
    // SII no llegó a identificar el documento: o sea en el error de esquema o de
    // firma, que son los que más importa poder leer.
    reparos: (datos.detalle_rep_rech ?? []).map((detalle: Record<string, unknown>) => ({
      tipo: detalle.tipo === null || detalle.tipo === undefined ? null : Number(detalle.tipo),
      folio: detalle.folio === null || detalle.folio === undefined ? null : Number(detalle.folio),
      estado: String(detalle.estado ?? ''),
      descripcion: String(detalle.descripcion ?? ''),
      errores: ((detalle.error as Record<string, unknown>[]) ?? []).map((error) => ({
        seccion: String(error.seccion ?? ''),
        nivel: Number(error.nivel ?? 0),
        codigo: Number(error.codigo ?? 0),
        descripcion: [error.descripcion, error.detalle].filter(Boolean).join(': '),
      })),
    })),
  };
}

/**
 * La fecha del envío y la de la consulta NO comparten parser.
 *
 * @param formato cuál de los dos formatos usa el endpoint que contestó
 */
export function leerFecha(texto: string | null, formato: 'envio' | 'consulta'): Date | null {
  if (!texto) return null;

  const partes = texto.match(
    formato === 'envio'
      ? /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/
      : /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})$/,
  );
  if (!partes) return null;

  const [anio, mes, dia] =
    formato === 'envio'
      ? [partes[1], partes[2], partes[3]]
      : [partes[3], partes[2], partes[1]];

  return new Date(
    Number(anio),
    Number(mes) - 1,
    Number(dia),
    Number(partes[4]),
    Number(partes[5]),
    Number(partes[6]),
  );
}

async function pedir(
  url: string,
  cuerpo: CuerpoMultipart | null,
  token: string,
  ambiente: AmbienteDelSii,
): Promise<{ cuerpo: string; esperaSugerida: number | null }> {
  let respuesta: Response;
  let texto: string;
  try {
    respuesta = await fetch(url, {
      method: cuerpo === null ? 'GET' : 'POST',
      headers: {
        // En una cookie, no en Authorization, y sin la palabra Bearer.
        Cookie: `TOKEN=${token}`,
        'User-Agent': AGENTE_DEL_SII,
        // El separador es nuestro: ver `multipart-del-sii.ts`.
        ...(cuerpo === null ? {} : { 'Content-Type': cuerpo.contentType }),
      },
      ...(cuerpo === null ? {} : { body: cuerpo.bytes }),
      signal: AbortSignal.timeout(ESPERA_MAXIMA),
    });
    // EL CUERPO SE LEE ADENTRO DEL TRY: las cabeceras pueden llegar y el
    // cuerpo cortarse o pasarse del tiempo. Eso es tan "sin respuesta" como no
    // recibir nada, y el sobre ya está en el SII.
    texto = Buffer.from(await respuesta.arrayBuffer()).toString('utf8');
  } catch (error) {
    const detalle = error instanceof Error ? error.message : 'no se pudo conectar';
    // CON EL SOBRE YA EN EL CABLE, CALLARSE NO ES RECHAZAR. Un corte por tiempo
    // o una conexión que se cae a mitad pueden pasar con el sobre ya recibido
    // por el SII: tratarlo como rechazo hacía que se reenviara con los mismos
    // folios. Solo la consulta (GET) y los fallos de antes de conectar siguen
    // siendo un fallo limpio, que se reintenta sin riesgo.
    if (cuerpo !== null && pudoHaberLlegado(error)) {
      throw new EnvioSinRespuestaDelSiiException(`al mandar el sobre de boletas en ${ambiente.nombre}`, detalle);
    }
    // Un certificado TLS que no valida o una dirección que no existe no es
    // una caída: es rechazo, con el motivo (R2.3).
    const deConfiguracion = motivoDeConfiguracion(error);
    if (deConfiguracion !== null) {
      throw new EnvioRechazadoPorElSiiException(`al hablarle al canal de boleta en ${ambiente.nombre}`, deConfiguracion);
    }
    // Sin conexión no salió nada: el SII no está disponible (R1.1), no rechazó.
    throw new SiiNoDisponibleException(`al hablarle al canal de boleta en ${ambiente.nombre}`, detalle);
  }

  // 405 ES LÍMITE EXCEDIDO, no un método equivocado. Reintentar de inmediato
  // empeora las cosas, así que el mensaje tiene que decir de qué se trata.
  if (respuesta.status === 405) {
    throw new EnvioLimitadoPorElSiiException(
      `al hablarle al canal de boleta en ${ambiente.nombre}`,
      'el SII cortó por exceso de peticiones. Hay que esperar antes de volver a intentar',
    );
  }

  if (respuesta.status === 401) {
    throw new EnvioRechazadoPorElSiiException(
      `al hablarle al canal de boleta en ${ambiente.nombre}`,
      'el token no llegó o ya no sirve',
    );
  }

  if (!respuesta.ok || esPaginaWeb(texto)) {
    const detalle = `el SII contestó ${respuesta.status}: ${texto.slice(0, 300)}`;
    // UN 5xx O UNA PÁGINA WEB DESPUÉS DE SUBIR NO DICE QUE NO LLEGÓ. El 502,
    // 503 o 504 lo pone el balanceador del SII, que pudo haber pasado el
    // sobre adentro antes de caerse. Solo un 4xx dice que no lo tomó.
    if (cuerpo !== null && !esErrorDelPedido(respuesta.status)) {
      throw new EnvioSinRespuestaDelSiiException(`al mandar el sobre de boletas en ${ambiente.nombre}`, detalle);
    }
    throw new EnvioRechazadoPorElSiiException(`al hablarle al canal de boleta en ${ambiente.nombre}`, detalle);
  }

  const espera = respuesta.headers.get('x-retry-after');

  return { cuerpo: texto, esperaSugerida: espera ? Number(espera) : null };
}

/** 4xx: el SII contestó que el pedido estaba mal y no lo tomó. */
export function esErrorDelPedido(status: number): boolean {
  return status >= 400 && status < 500;
}

/**
 * La respuesta del envío que no se puede leer no es un rechazo: el sobre ya
 * subió, y lo que se rompió es la respuesta. Queda en duda.
 */
function jsonDeLaRecepcion(cuerpo: string): Record<string, unknown> {
  let datos: unknown;
  try {
    datos = JSON.parse(cuerpo);
  } catch {
    throw new EnvioSinRespuestaDelSiiException(
      'al mandar el sobre de boletas',
      `se esperaba JSON y llegó otra cosa: ${cuerpo.slice(0, 300)}`,
    );
  }
  return typeof datos === 'object' && datos !== null ? (datos as Record<string, unknown>) : {};
}

function comoJson(cuerpo: string): Record<string, any> {
  try {
    return JSON.parse(cuerpo);
  } catch {
    throw new EnvioRechazadoPorElSiiException(
      'al leer la respuesta del canal de boleta',
      `se esperaba JSON y llegó otra cosa: ${cuerpo.slice(0, 300)}`,
    );
  }
}
