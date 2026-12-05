import { Injectable, Logger } from '@nestjs/common';
import { DatosDelPadron, PadronDeContribuyentesPort } from '../../domain/ports/padron-de-contribuyentes.port';

/**
 * EL PADRÓN PÚBLICO DE CONTRIBUYENTES AUTORIZADOS, del propio SII.
 *
 * El SII publica abierta la consulta "Empresas Autorizadas" a emitir documentos
 * tributarios electrónicos: se le manda un RUT y devuelve la razón social, el
 * número y la fecha de la resolución que lo autorizó, y qué documentos puede
 * emitir. Sin clave, sin captcha y sin costo, porque es información pública.
 *
 * LO QUE ESTO PRUEBA: que ese RUT existe como contribuyente y está autorizado.
 * LO QUE NO PRUEBA: que quien lo escribió sea su dueño. Cualquiera puede
 * escribir el RUT de una empresa ajena y esta consulta va a decir que existe.
 * Para eso están las otras dos pruebas, más fuertes, que exigen tener algo:
 * el archivo de folios firmado por el SII, y el certificado digital.
 *
 * ES UNA PÁGINA WEB, NO UN CONTRATO. El SII no versiona esto ni promete que no
 * va a cambiar, así que todo el archivo está escrito para fallar blando: si el
 * HTML cambia, si tarda, si no responde, devuelve `null` y el negocio sigue
 * andando exactamente igual. Nada del sistema depende de esta consulta; lo
 * único que se pierde es un sello informativo.
 */
const URL_CONSULTA = 'https://palena.sii.cl/cvc_cgi/dte/ee_empresa_rut';
const TIEMPO_MAXIMO_MS = 8_000;

/** Lo que responde el SII cuando el RUT no figura en el padrón. */
const NO_FIGURA = 'no corresponde a una empresa autorizada';

@Injectable()
export class PadronDteSiiAdapter extends PadronDeContribuyentesPort {
  private readonly logger = new Logger(PadronDteSiiAdapter.name);

  async consultar(rut: string): Promise<DatosDelPadron | null> {
    const partes = partirRut(rut);
    if (partes === null) return null;

    let html: string;
    try {
      // Timeout propio: sin esto, un SII lento deja colgada la pantalla de
      // configuración del comerciante hasta que el navegador se aburra.
      const corte = AbortSignal.timeout(TIEMPO_MAXIMO_MS);
      const respuesta = await fetch(URL_CONSULTA, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `RUT_EMP=${partes.cuerpo}&DV_EMP=${partes.dv}`,
        signal: corte,
      });
      if (!respuesta.ok) return null;
      // La página del SII es de 2003 y viene en latin-1: leída como UTF-8, cada
      // eñe y cada acento de la razón social sale roto.
      html = new TextDecoder('iso-8859-1').decode(await respuesta.arrayBuffer());
    } catch (error) {
      this.logger.warn(
        `No pudimos consultar el padrón del SII para ${rut}`,
        error instanceof Error ? error.message : error,
      );
      return null;
    }

    return interpretarRespuesta(html);
  }
}

/** `12.345.678-5` → `{ cuerpo: '12345678', dv: '5' }`. `null` si no tiene forma de RUT. */
function partirRut(rut: string): { cuerpo: string; dv: string } | null {
  const limpio = rut.replace(/[^0-9kK]/g, '').toUpperCase();
  if (limpio.length < 7 || limpio.length > 9) return null;
  return { cuerpo: limpio.slice(0, -1), dv: limpio.slice(-1) };
}

/**
 * Saca de la página lo que importa. Exportada para poder probar el parseo con
 * respuestas reales guardadas, sin salir a la red en cada corrida de tests.
 */
export function interpretarRespuesta(html: string): DatosDelPadron | null {
  const texto = sinEtiquetas(html);
  if (texto.includes(NO_FIGURA)) {
    return { autorizado: false, razonSocial: null, documentosAutorizados: [] };
  }

  const razonSocial = valorDeLaFila(html, 'Social');
  // Sin razón social no hay respuesta que entender: o cambió la página, o
  // devolvió algo que no es la ficha de un contribuyente. Mejor "no pudimos
  // preguntar" que inventar un "sí" a partir de un HTML que no reconocemos.
  if (razonSocial === null) return null;

  return {
    autorizado: true,
    razonSocial,
    documentosAutorizados: codigosDeDocumento(html),
  };
}

/**
 * La ficha son filas de dos celdas: etiqueta y valor. Se busca la fila cuya
 * etiqueta contiene la palabra dada y se devuelve la celda siguiente.
 */
function valorDeLaFila(html: string, etiqueta: string): string | null {
  const filas = html.split(/<tr[^>]*>/i);
  for (const fila of filas) {
    const celdas = [...fila.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => limpiar(m[1]));
    if (celdas.length >= 2 && celdas[0].includes(etiqueta) && celdas[1] !== '') {
      return celdas[1];
    }
  }
  return null;
}

/** Los códigos de DTE de la tabla de abajo: la primera celda de cada fila de 4. */
function codigosDeDocumento(html: string): number[] {
  const codigos: number[] = [];
  for (const fila of html.split(/<tr[^>]*>/i)) {
    const celdas = [...fila.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => limpiar(m[1]));
    if (celdas.length === 4 && /^\d{2,3}$/.test(celdas[0])) {
      codigos.push(parseInt(celdas[0], 10));
    }
  }
  return codigos;
}

function sinEtiquetas(html: string): string {
  return limpiar(html.replace(/<[^>]*>/g, ' '));
}

/** Saca etiquetas, resuelve las entidades que usa la página y colapsa espacios. */
function limpiar(fragmento: string): string {
  return fragmento
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&oacute;/gi, 'ó')
    .replace(/&aacute;/gi, 'á')
    .replace(/&eacute;/gi, 'é')
    .replace(/&iacute;/gi, 'í')
    .replace(/&uacute;/gi, 'ú')
    .replace(/&ntilde;/gi, 'ñ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}
