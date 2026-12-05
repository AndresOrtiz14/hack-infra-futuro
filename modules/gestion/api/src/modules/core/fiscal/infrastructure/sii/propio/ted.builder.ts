import { diaChileno, momentoChileno } from '../../../../../../shared/domain/dia-chileno';
import * as forge from 'node-forge';
import { comoLoAceptaElSii } from './texto-del-sii';

/**
 * EL TIMBRE ELECTRÓNICO, QUE ES LO QUE HACE VÁLIDO AL DOCUMENTO.
 *
 * El timbre (TED) es el bloque que va impreso como código de barras en la
 * boleta y adentro del XML. Dice quién emite, con qué folio, a quién, por
 * cuánto, y lleva pegado el CAF firmado por el SII. Sin él el documento no
 * existe: es lo que prueba que ese folio se lo dio el SII a ese RUT.
 *
 * ESTA ES LA PIEZA MÁS DELICADA DE TODO EL PROYECTO, y no porque sea difícil de
 * armar sino porque el SII le puso reglas propias que NO son las del resto del
 * documento:
 *
 *  1. SE FIRMA CON LA LLAVE DEL CAF, no con el certificado digital del
 *     contribuyente. Son dos llaves distintas de dos fuentes distintas, y es el
 *     error más común al implementar esto.
 *  2. NO USA XMLDSig. El resto del documento sí; el timbre tiene su propio
 *     formato, con la firma en base64 dentro de `<FRMT>`.
 *  3. EL TEXTO VA EN ISO-8859-1, no en UTF-8. Con una "ñ" o un acento en la
 *     razón social, firmar sobre los bytes equivocados produce una firma que no
 *     valida, y el SII rechaza el documento sin decir por qué.
 *  4. SIN ESPACIOS NI SALTOS DE LÍNEA entre etiquetas.
 *
 * LO QUE SE FIRMA Y LO QUE SE ESCRIBE NO SON EL MISMO TEXTO, y esto se comprobó
 * contra el proveedor el 13-08-2026 pidiéndole el mismo documento:
 *
 *  - SE FIRMA sobre el `<DD>` con los espacios entre etiquetas sacados,
 *    incluidos los del nodo `<CAF>`.
 *  - SE ESCRIBE el `<CAF>` tal como venía en el archivo del SII, con sus saltos
 *    de línea intactos.
 *
 * Parece una contradicción y no lo es: el SII normaliza antes de verificar, así
 * que la firma vale igual, y el documento conserva el nodo como lo entregó el
 * SII. La prueba de que es correcto es dura: firmando así, nuestra firma sale
 * IDÉNTICA carácter por carácter a la del proveedor para el mismo documento.
 */

/** Lo que el SII pide adentro del `<DD>`, en este orden y ninguno más. */
export interface DatosDelTimbre {
  rutEmisor: string;
  tipoDte: number;
  folio: number;
  fechaEmision: Date;
  rutReceptor: string;
  razonSocialReceptor: string;
  montoTotal: number;
  /** La descripción del PRIMER item del detalle. Solo el primero. */
  primerItem: string;
  /** El nodo `<CAF>` tal como salió del archivo del SII. */
  nodoCafXml: string;
  /** La llave privada que venía en ese mismo CAF, en PEM. */
  llavePrivadaPem: string;
  /**
   * Cuándo se generó el timbre. Va como parámetro y no se toma del reloj
   * adentro para que los tests puedan fijarlo: sin esto, comparar dos timbres
   * del mismo documento es imposible.
   */
  momento: Date;
}

/** El SII trunca estos dos campos, y si nos pasamos rechaza el documento. */
const LARGO_MAXIMO_RAZON_SOCIAL = 40;
const LARGO_MAXIMO_ITEM = 40;

export function construirTimbre(datos: DatosDelTimbre): string {
  // El que va en el documento conserva el CAF como vino del SII.
  const paraElDocumento = construirDatosDelDocumento(datos);
  // El que se firma va aplanado. Los campos que armamos nosotros ya vienen sin
  // espacios, así que en la práctica esto solo afecta al nodo del CAF.
  const firma = firmarConLlaveDelCaf(sinEspaciosEntreTags(paraElDocumento), datos.llavePrivadaPem);
  return `<TED version="1.0">${paraElDocumento}<FRMT algoritmo="SHA1withRSA">${firma}</FRMT></TED>`;
}

/**
 * El `<DD>` tal como va escrito en el documento.
 *
 * Se arma sin ningún espacio propio: no es que se "limpie" después, es que
 * nunca se le pone. Lo único que trae espacios es el nodo del CAF, y esos se
 * respetan porque el archivo es del SII.
 */
function construirDatosDelDocumento(datos: DatosDelTimbre): string {
  const campos = [
    `<RE>${escapar(datos.rutEmisor)}</RE>`,
    `<TD>${datos.tipoDte}</TD>`,
    `<F>${datos.folio}</F>`,
    `<FE>${enFecha(datos.fechaEmision)}</FE>`,
    `<RR>${escapar(datos.rutReceptor)}</RR>`,
    `<RSR>${escapar(recortar(datos.razonSocialReceptor, LARGO_MAXIMO_RAZON_SOCIAL))}</RSR>`,
    // Entero sin decimales: el SII no acepta centavos en el timbre.
    `<MNT>${Math.round(datos.montoTotal)}</MNT>`,
    `<IT1>${escapar(recortar(datos.primerItem, LARGO_MAXIMO_ITEM))}</IT1>`,
    // Tal cual vino del archivo: es del SII y no nos toca reformatearlo.
    datos.nodoCafXml.trim(),
    `<TSTED>${enFechaYHora(datos.momento)}</TSTED>`,
  ];
  return `<DD>${campos.join('')}</DD>`;
}

/**
 * Firma sobre los BYTES EN ISO-8859-1, no sobre el texto.
 *
 * `latin1` de Node es ISO-8859-1, así que no hace falta ninguna librería
 * aparte. La diferencia importa solo cuando hay acentos o eñes, que en un
 * comercio chileno hay siempre: en UTF-8 una "ñ" son dos bytes y en ISO-8859-1
 * uno, y firmar sobre los bytes equivocados da una firma que no valida.
 */
function firmarConLlaveDelCaf(dd: string, llavePem: string): string {
  const llave = forge.pki.privateKeyFromPem(llavePem);
  const resumen = forge.md.sha1.create();
  resumen.update(Buffer.from(dd, 'latin1').toString('binary'));
  return forge.util.encode64(llave.sign(resumen));
}

/** Quita solo lo que hay ENTRE etiquetas, nunca lo que hay adentro de un valor. */
function sinEspaciosEntreTags(xml: string): string {
  return xml.replace(/>\s+</g, '><').trim();
}

/**
 * `AAAA-MM-DD` en hora de CHILE, no la del servidor: el SII no quiere zona
 * horaria acá, y producción corre en UTC (F2.1 del 01-12). Tiene que ser el
 * mismo día que el `FchEmis` del documento.
 */
function enFecha(fecha: Date): string {
  return diaChileno(fecha);
}

/** `AAAA-MM-DDTHH:MM:SS`, también en hora de Chile y también sin zona. */
function enFechaYHora(momento: Date): string {
  return momentoChileno(momento);
}

/**
 * Un "&" en la razón social rompe el XML entero si no se escapa. Pasa de
 * verdad: hay negocios que se llaman "Pérez & Hijos". Antes, el texto pasa a
 * lo que acepta el SII, igual que en el cuerpo (ver `texto-del-sii`).
 */
function escapar(texto: string): string {
  return comoLoAceptaElSii(texto)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Se limpia ANTES de medir, igual que en el cuerpo: así el primer producto dice lo mismo en los dos. */
function recortar(texto: string, largo: number): string {
  const limpio = comoLoAceptaElSii(texto);
  return limpio.length <= largo ? limpio : limpio.slice(0, largo);
}
