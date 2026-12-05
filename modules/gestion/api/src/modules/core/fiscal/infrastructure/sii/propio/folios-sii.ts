/**
 * PEDIRLE FOLIOS AL SII SIN INTERMEDIARIOS.
 *
 * EL SII NO TIENE API DE FOLIOS. Ni SOAP ni REST: la única forma de conseguir un
 * CAF es la misma pantalla de "Timbraje Electrónico" que usa una persona, y eso
 * es lo que hacen TODOS los proveedores que venden folios por API, incluido el
 * que usábamos. Lo que se paga no es una integración: es que otro mantenga este
 * mismo recorrido cuando el SII le mueve el HTML.
 *
 * DOS AUTENTICACIONES DISTINTAS, Y ES LA TRAMPA DE ACÁ. El token que sirve para
 * mandar documentos (`autenticacion-factura-sii`) NO abre estas páginas: el SII
 * contesta 302 al login por certificado. Acá el certificado se presenta en el
 * TLS mismo, y lo que queda es una sesión con cookies.
 *
 * Y UN DETALLE QUE CUESTA ENCONTRAR: Node no puede abrir los `.pfx` chilenos
 * (su OpenSSL rechaza el cifrado viejo con que vienen). Por eso acá se recibe el
 * certificado YA en PEM, que es como lo entrega `credencialesParaFirmar`.
 *
 * OJO CON LOS PASOS 3 Y 4: son los que ASIGNAN. Una vez que el SII confirma un
 * rango, ese rango se gastó, se baje o no el archivo. En certificación da igual;
 * en producción un rango quemado es un rango que hay que explicar.
 */
import * as https from 'node:https';
import { FoliosAsignadosSinCargarException, FoliosRechazadosPorElSiiException } from '../../../fiscal.exceptions';
import { AmbienteSii } from '../../../domain/value-objects/ambiente-sii.vo';
import type { CredencialesDeFirma } from './xmldsig.firmador';

/**
 * El login por certificado. Es el mismo para los dos ambientes: lo que decide
 * si se está en certificación o en producción es a qué servidor se le pide
 * después, no dónde se inicia la sesión.
 */
const LOGIN_CON_CERTIFICADO = 'https://herculesr.sii.cl/cgi_AUT2000/CAutInicio.cgi';

export function servidorDeFolios(ambiente: AmbienteSii): string {
  return ambiente.esProduccion() ? 'https://palena.sii.cl' : 'https://maullin.sii.cl';
}

export interface PeticionAlSii {
  url: string;
  metodo?: 'GET' | 'POST';
  cuerpo?: string;
  cookies?: string;
}

export interface RespuestaDelSii {
  status: number;
  cookies: string[];
  /** El cuerpo en latin1, que es como el SII manda estas páginas. */
  cuerpo: string;
}

/** Cómo se habla con el SII. Se puede reemplazar para probar sin red. */
export type TransporteDelSii = (
  peticion: PeticionAlSii,
  credenciales: CredencialesDeFirma,
) => Promise<RespuestaDelSii>;

export interface SolicitudDeFolios {
  /** El RUT de la empresa, con guión. */
  rutEmpresa: string;
  tipoDte: number;
  cantidad: number;
}

export interface FoliosAutorizados {
  desde: number;
  hasta: number;
  /** El CAF tal como lo entrega el SII, para guardarlo entero. */
  xmlCaf: string;
}

/**
 * Pide un lote de folios y devuelve el CAF.
 *
 * Son cinco pasos porque el SII los hizo cinco: no hay atajo, y saltarse uno
 * devuelve la pantalla de login sin decir por qué.
 */
export async function solicitarFoliosAlSii(
  solicitud: SolicitudDeFolios,
  credenciales: CredencialesDeFirma,
  ambiente: AmbienteSii,
  transporte: TransporteDelSii = porHttps,
): Promise<FoliosAutorizados> {
  const servidor = servidorDeFolios(ambiente);
  const [cuerpoRut, digito] = solicitud.rutEmpresa.replace(/\./g, '').split('-');

  // 1. La sesión. El certificado viaja en el TLS, no en el cuerpo.
  const sesion = await transporte(
    {
      url: LOGIN_CON_CERTIFICADO,
      metodo: 'POST',
      cuerpo: `referencia=${encodeURIComponent(`${servidor}/cvc_cgi/dte/of_solicita_folios`)}`,
    },
    credenciales,
  );
  const cookies = soloElValor(sesion.cookies);
  if (cookies === '') {
    throw new FoliosRechazadosPorElSiiException(
      'el SII no abrió sesión con el certificado. Puede estar vencido, o no ser el del contribuyente.',
    );
  }

  // 2. Qué empresa. Navega, no asigna.
  await transporte(
    {
      url: `${servidor}/cvc_cgi/dte/of_solicita_folios_dcto`,
      metodo: 'POST',
      cookies,
      cuerpo: `RUT_EMP=${cuerpoRut}&DV_EMP=${digito}&ACEPTAR=${encodeURIComponent('Continuar')}`,
    },
    credenciales,
  );

  // 3. Qué documento y cuántos. ACÁ EMPIEZA A ASIGNAR.
  const confirmacion = await transporte(
    {
      url: `${servidor}/cvc_cgi/dte/of_confirma_folio`,
      metodo: 'POST',
      cookies,
      cuerpo:
        `RUT_EMP=${cuerpoRut}&DV_EMP=${digito}&FOLIO_INICIAL=0&COD_DOCTO=${solicitud.tipoDte}` +
        `&AFECTO_IVA=S&ANOTACION=N&CON_CREDITO=&CON_AJUSTE=&FACTOR=` +
        `&CANT_DOCTOS=${solicitud.cantidad}&ACEPTAR=${encodeURIComponent('Solicitar Numeracion')}`,
    },
    credenciales,
  );

  // 3b. EL PRIMER TIMBRAJE DE UN TIPO TIENE UN PASO MÁS. Quien nunca pidió
  // folios de ese documento no tiene desde dónde seguir, así que el SII pide
  // confirmar el folio inicial antes de mostrar el rango. La página dice
  // "Disponible 0, Máximo Autorizado 0, Ingrese Folio Inicial" y SE LEE COMO
  // UN RECHAZO, pero no lo es: es un formulario que vuelve a
  // `of_confirma_folio` con el folio inicial ya propuesto (1). Así lo
  // encontramos con don Claudio el 13-09-2026, y así se había leído mal el
  // mismo caso con las notas de crédito de GESTIO la tarde anterior.
  const primerTimbraje = camposDelFormulario(confirmacion.cuerpo, 'of_confirma_folio');
  const conFolioInicial =
    primerTimbraje !== null && primerTimbraje.FOLIO_INICIAL !== undefined
      ? await transporte(
          {
            url: `${servidor}/cvc_cgi/dte/of_confirma_folio`,
            metodo: 'POST',
            cookies,
            // Se respeta el folio inicial que propone el SII: es el que corresponde
            // a un contribuyente sin historial en ese tipo de documento.
            cuerpo: comoFormulario({ ...primerTimbraje, ACEPTAR: 'Confirmar Folio Inicial' }),
          },
          credenciales,
        )
      : confirmacion;

  const aConfirmar = camposDelFormulario(conFolioInicial.cuerpo, 'of_genera_folio');
  if (aConfirmar === null) {
    // Acá aterrizan los motivos de verdad: el tipo de documento que el
    // contribuyente no tiene autorizado, la verificación de actividades que le
    // falta, el ambiente en el que no está habilitado. El SII los escribe en la
    // página, no en un código de error.
    throw new FoliosRechazadosPorElSiiException(motivoDeLaPagina(conFolioInicial.cuerpo));
  }

  // 4. Obtener los folios. El rango ya es suyo después de esto. DESDE ACÁ, lo
  // que falle ya no es un rechazo: es un rango asignado que no llegó, y pedir
  // de nuevo quemaría otro (`FoliosAsignadosSinCargarException`). El rango que
  // propuso el SII en la pantalla anterior es el que se acaba de llevar.
  const rangoPropuesto = rangoDelFormulario(aConfirmar);
  const autorizacion = await conElRangoAsignado(rangoPropuesto, () =>
    transporte(
      {
        url: `${servidor}/cvc_cgi/dte/of_genera_folio`,
        metodo: 'POST',
        cookies,
        cuerpo: comoFormulario({ ...aConfirmar, ACEPTAR: 'Obtener Folios' }),
      },
      credenciales,
    ),
  );

  const aBajar = camposDelFormulario(autorizacion.cuerpo, 'of_genera_archivo');
  if (aBajar === null) {
    throw new FoliosAsignadosSinCargarException(
      rangoPropuesto,
      `el SII no mostró el archivo para bajar (${motivoDeLaPagina(autorizacion.cuerpo)})`,
    );
  }
  const rangoAsignado = rangoDelFormulario(aBajar) ?? rangoPropuesto;

  // 5. El archivo.
  const archivo = await conElRangoAsignado(rangoAsignado, () =>
    transporte(
      {
        url: `${servidor}/cvc_cgi/dte/of_genera_archivo`,
        metodo: 'POST',
        cookies,
        cuerpo: comoFormulario({ ...aBajar, ACEPTAR: 'AQUI' }),
      },
      credenciales,
    ),
  );

  if (!archivo.cuerpo.includes('<AUTORIZACION>')) {
    throw new FoliosAsignadosSinCargarException(
      rangoAsignado,
      `el SII autorizó los folios pero no entregó el archivo (${motivoDeLaPagina(archivo.cuerpo)})`,
    );
  }

  return {
    desde: Number(aBajar.FOLIO_INI),
    hasta: Number(aBajar.FOLIO_FIN),
    xmlCaf: archivo.cuerpo,
  };
}

/** El rango que traen los campos escondidos de una pantalla, si vienen enteros y en orden. */
function rangoDelFormulario(campos: Record<string, string>): { desde: number; hasta: number } | null {
  const desde = Number(campos.FOLIO_INI);
  const hasta = Number(campos.FOLIO_FIN);
  return Number.isInteger(desde) && Number.isInteger(hasta) && desde > 0 && hasta >= desde ? { desde, hasta } : null;
}

/**
 * Un paso que corre con el rango ya asignado. Si la conexión se corta acá no
 * sabemos si el SII alcanzó a entregar, pero el rango ya es del contribuyente:
 * se trata como asignado y sin cargar, nunca como un rechazo que se reintenta.
 */
async function conElRangoAsignado<T>(
  rango: { desde: number; hasta: number } | null,
  paso: () => Promise<T>,
): Promise<T> {
  try {
    return await paso();
  } catch (error) {
    throw new FoliosAsignadosSinCargarException(
      rango,
      'se cortó la comunicación con el SII',
      error instanceof Error ? error.message : String(error),
    );
  }
}

/**
 * Los campos ocultos del formulario que apunta a cierta acción.
 *
 * El SII encadena sus pantallas así: cada una trae en campos escondidos lo que
 * la siguiente necesita. Devuelve `null` cuando ese formulario no está, que es
 * como se ve un rechazo desde acá.
 */
export function camposDelFormulario(html: string, accion: string): Record<string, string> | null {
  const formulario = new RegExp(`<form[^>]*action="[^"]*${accion}"[^>]*>([\\s\\S]*?)</form>`, 'i').exec(
    html,
  );
  if (formulario === null) return null;

  const campos: Record<string, string> = {};
  for (const campo of formulario[1].matchAll(/<input[^>]*>/gi)) {
    const nombre = /name="?([\w]+)"?/i.exec(campo[0])?.[1];
    // El SII no es parejo con las comillas: la misma página trae `value="10"`
    // y `value=1`. Leer solo las comillas dejaba afuera el folio inicial del
    // primer timbraje, y el paso se saltaba sin decir nada.
    const encontrado = /value=(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(campo[0]);
    const valor = encontrado ? (encontrado[1] ?? encontrado[2] ?? encontrado[3]) : undefined;
    // El botón de enviar lo pone quien llama, con el texto que corresponda.
    if (nombre !== undefined && valor !== undefined && nombre !== 'ACEPTAR') {
      campos[nombre] = valor;
    }
  }
  return campos;
}

/** La página del SII, en cristiano, para poder repetir el motivo del rechazo. */
export function motivoDeLaPagina(html: string): string {
  const texto = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&aacute;/g, 'á')
    .replace(/&eacute;/g, 'é')
    .replace(/&iacute;/g, 'í')
    .replace(/&oacute;/g, 'ó')
    .replace(/&uacute;/g, 'ú')
    .replace(/&ntilde;/g, 'ñ')
    .replace(/\s+/g, ' ')
    .trim();

  // Todas las pantallas arrancan con el mismo par de frases, que no dicen nada
  // y se comen el espacio del motivo de verdad.
  const RELLENO = [
    /^.*?SOLICITUD DE TIMBRAJE ELECTRONICO(?: DE DOCUMENTOS)?/i,
    /En esta p[áa]gina podr[áa] solicitar rangos de numeraci[óo]n[^.]*\./i,
    /A trav[ée]s de esta aplicaci[óo]n[^.]*\./i,
  ];
  const util = RELLENO.reduce((texto, frase) => texto.replace(frase, ' '), texto)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400);
  return util === '' ? 'no explicó por qué' : util;
}

function comoFormulario(campos: Record<string, string>): string {
  return Object.entries(campos)
    .map(([nombre, valor]) => `${nombre}=${encodeURIComponent(valor)}`)
    .join('&');
}

function soloElValor(cookies: string[]): string {
  return cookies.map((cookie) => cookie.split(';')[0]).join('; ');
}

/**
 * CUÁNTO SE ESPERA CADA PANTALLA DEL SII (29-11-2026). Antes no había tope: un
 * SII que aceptaba la conexión y no contestaba dejaba el pedido colgado para
 * siempre, y el pedido automático, que recorre los negocios uno detrás de
 * otro, se quedaba parado para todos hasta reiniciar el servidor. Con el tope
 * el pedido se suelta con un error y la vuelta sigue con el negocio siguiente.
 * Es el mismo minuto que esperan el envío y la autenticación.
 *
 * Si se corta en los pasos 4 o 5, el rango ya puede estar asignado: eso lo
 * trata `conElRangoAsignado`, que no lo reintenta.
 */
export const ESPERA_MAXIMA_POR_PANTALLA_MS = 60_000;

/** El transporte de verdad: HTTPS presentando el certificado del contribuyente. */
export const porHttps = (
  peticion: PeticionAlSii,
  credenciales: CredencialesDeFirma,
  esperaMaximaMs: number = ESPERA_MAXIMA_POR_PANTALLA_MS,
): Promise<RespuestaDelSii> =>
  new Promise((resolver, rechazar) => {
    const destino = new URL(peticion.url);
    const peticionHttps = https.request(
      {
        host: destino.host,
        path: destino.pathname + destino.search,
        method: peticion.metodo ?? 'GET',
        key: credenciales.llavePrivadaPem,
        cert: credenciales.certificadoPem,
        headers: {
          // Sin esto algunas pantallas del SII contestan una página vacía.
          'User-Agent': 'Mozilla/5.0',
          ...(peticion.cookies ? { Cookie: peticion.cookies } : {}),
          ...(peticion.cuerpo
            ? {
                'Content-Type': 'application/x-www-form-urlencoded',
                'Content-Length': Buffer.byteLength(peticion.cuerpo),
              }
            : {}),
        },
      },
      (respuesta) => {
        const trozos: Buffer[] = [];
        respuesta.on('data', (trozo: Buffer) => trozos.push(trozo));
        // Cortada a mitad de la página (también por el tope): sin esto el
        // error no tenía quién lo escuchara.
        respuesta.on('error', fallar);
        respuesta.on('end', () => {
          clearTimeout(reloj);
          resolver({
            status: respuesta.statusCode ?? 0,
            cookies: respuesta.headers['set-cookie'] ?? [],
            cuerpo: Buffer.concat(trozos).toString('latin1'),
          });
        });
      },
    );
    const reloj = setTimeout(() => {
      const error = new Error(`el SII no contestó en ${Math.round(esperaMaximaMs / 1000)} segundos`);
      peticionHttps.destroy(error);
      fallar(error);
    }, esperaMaximaMs);
    const fallar = (error: Error) => {
      clearTimeout(reloj);
      rechazar(error);
    };
    peticionHttps.on('error', fallar);
    if (peticion.cuerpo) peticionHttps.write(peticion.cuerpo);
    peticionHttps.end();
  });
