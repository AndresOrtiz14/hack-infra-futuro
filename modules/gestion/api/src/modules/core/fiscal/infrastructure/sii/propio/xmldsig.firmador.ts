import * as forge from 'node-forge';

/**
 * LA FIRMA DEL DOCUMENTO, QUE NO ES LA MISMA QUE LA DEL TIMBRE.
 *
 * Un DTE lleva DOS firmas y es fácil confundirlas:
 *
 *  - El TIMBRE se firma con la llave que viene dentro del CAF, tiene formato
 *    propio del SII y prueba que el folio es legítimo. Está en `ted.builder`.
 *  - EL DOCUMENTO se firma con el CERTIFICADO DIGITAL del contribuyente, usa
 *    XMLDSig estándar del W3C, y prueba quién emitió. Es lo que hace este
 *    archivo.
 *
 * LA REGLA QUE MÁS CUESTA VER: la canonicalización c14n convierte los saltos de
 * línea `\r\n` en `\n`. El documento viaja al SII con saltos de Windows, pero lo
 * que se firma es la versión con saltos Unix. Quien firme los bytes tal como
 * salen produce una firma que no valida, y el SII rechaza sin explicar.
 *
 * Y una que sorprende por lo contrario: NO lleva transform
 * `enveloped-signature`. Se usa cuando la firma está DENTRO de lo que firma;
 * acá la firma es hermana del `<Documento>` y lo referencia por su `ID`, así
 * que no tiene que excluirse a sí misma. Agregarlo de más también rompe.
 *
 * Verificado el 13-08-2026 contra un documento generado por el proveedor, que
 * es un documento que el SII acepta.
 */

const NS = 'http://www.w3.org/2000/09/xmldsig#';
const C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';
const RSA_SHA1 = `${NS}rsa-sha1`;
const SHA1 = `${NS}sha1`;
/** Solo lo usa la firma envolvente. Ver `firmarEnvolviendo`. */
const ENVELOPED = `${NS}enveloped-signature`;

export interface CredencialesDeFirma {
  /** La llave privada del certificado del contribuyente, en PEM. */
  llavePrivadaPem: string;
  /** Su certificado, en PEM. De acá salen el módulo, el exponente y el X509. */
  certificadoPem: string;
}

/**
 * Devuelve el `<Signature>` listo para poner después del `</Documento>`.
 *
 * @param documentoXml el `<Documento>` completo, tal como va a viajar
 * @param id el valor del atributo `ID` de ese documento, al que apunta la firma
 */
export function firmarDocumento(
  documentoXml: string,
  id: string,
  credenciales: CredencialesDeFirma,
): string {
  return firmarElemento(documentoXml, id, credenciales, []);
}

/**
 * Lo mismo, para un elemento que hereda espacios de nombres de su padre.
 *
 * Es el caso del `<SetDTE>` dentro del sobre: el documento no declaraba
 * ninguno, el sobre declara dos. Ver `conHeredados` para por qué eso cambia lo
 * que se firma.
 */
export function firmarElemento(
  elementoXml: string,
  id: string,
  credenciales: CredencialesDeFirma,
  heredados: EspacioDeNombres[],
): string {
  return firmarApuntandoAlId(elementoXml, id, C14N, credenciales, heredados);
}

/**
 * LA TERCERA FORMA, QUE MEZCLA LAS DOS ANTERIORES.
 *
 * El resumen de ventas diarias (el ex reporte de consumo de folios) firma como
 * el sobre, apuntando al `ID` del documento, pero declara el transform
 * `enveloped-signature` como si la firma estuviera adentro. No lo está: es
 * hermana del `<DocumentoConsumoFolios>`, así que el transform no saca nada y
 * daría igual el resumen.
 *
 * Se copia igual porque así vienen los 615 reportes de producción que el SII
 * aceptó, y contra el SII conviene parecerse a lo que ya pasó antes que tener
 * razón sobre lo que dice la norma.
 */
export function firmarElementoEnvuelto(
  elementoXml: string,
  id: string,
  credenciales: CredencialesDeFirma,
  heredados: EspacioDeNombres[],
): string {
  return firmarApuntandoAlId(elementoXml, id, ENVELOPED, credenciales, heredados);
}

function firmarApuntandoAlId(
  elementoXml: string,
  id: string,
  transform: string,
  credenciales: CredencialesDeFirma,
  heredados: EspacioDeNombres[],
): string {
  const digest = resumenBase64(canonicalizar(elementoXml, heredados));
  const signedInfo = construirSignedInfo(id, digest, transform);

  // EL SIGNEDINFO HEREDA MÁS DE LO QUE PARECE.
  //
  // Al canonicalizarlo suelto hereda el espacio de nombres de la firma que lo
  // contiene, que es lo evidente. Pero TAMBIÉN hereda los que estén declarados
  // más arriba y que la firma no pise: dentro del sobre, el `xmlns:xsi` del
  // `<EnvioBOLETA>`.
  //
  // Descubierto el 13-08-2026 de la peor forma posible, que resultó ser la
  // mejor: los dos SignedInfo salían IDÉNTICOS carácter por carácter y las
  // firmas distintas. Si el texto es el mismo y la firma no, lo que cambia es
  // lo que se canonicaliza. En el documento no se notaba porque el `<DTE>` no
  // declara ningún espacio de nombres.
  const delSignedInfo = [
    // El de la firma va primero y pisa cualquier espacio por defecto de arriba.
    { prefijo: '', uri: NS },
    ...heredados.filter((ns) => ns.prefijo !== ''),
  ];

  const llave = forge.pki.privateKeyFromPem(credenciales.llavePrivadaPem);
  const resumen = forge.md.sha1.create();
  resumen.update(canonicalizar(signedInfo, delSignedInfo), 'utf8');
  const firma = forge.util.encode64(llave.sign(resumen));

  return (
    `<Signature xmlns="${NS}">` +
    signedInfo +
    `<SignatureValue>${firma}</SignatureValue>` +
    construirKeyInfo(credenciales.certificadoPem) +
    '</Signature>'
  );
}

/**
 * LA OTRA FIRMA: la que va DENTRO de lo que firma.
 *
 * Se usa para autenticarse ante el SII, donde el `<Signature>` es hijo del
 * `<getToken>` que está firmando. Es el caso contrario al del DTE, y por eso
 * cambian las dos cosas que en el DTE llamaban la atención por ausencia:
 *
 *  - la referencia va VACÍA (`URI=""`), que en XMLDSig significa "el documento
 *    entero" en vez de "el elemento con este ID",
 *  - y SÍ lleva el transform `enveloped-signature`, que es lo que le dice al
 *    verificador que saque la firma antes de calcular el resumen.
 *
 * Acá el resumen se calcula sobre el documento sin firma porque la firma
 * todavía no existe, así que sale bien solo.
 */
export function firmarEnvolviendo(documentoXml: string, credenciales: CredencialesDeFirma): string {
  const digest = resumenBase64(canonicalizar(documentoXml));
  const signedInfo = construirSignedInfo(null, digest, ENVELOPED);

  const llave = forge.pki.privateKeyFromPem(credenciales.llavePrivadaPem);
  const resumen = forge.md.sha1.create();
  resumen.update(canonicalizar(signedInfo, [{ prefijo: '', uri: NS }]), 'utf8');

  return (
    `<Signature xmlns="${NS}">` +
    signedInfo +
    `<SignatureValue>${forge.util.encode64(llave.sign(resumen))}</SignatureValue>` +
    construirKeyInfo(credenciales.certificadoPem) +
    '</Signature>'
  );
}

/**
 * @param id a qué apunta la referencia, o `null` para apuntar al documento
 *   entero, que es lo que obliga a excluir la firma de sí misma.
 * @param transform el único transform de la referencia. No se deduce del `id`
 *   porque las tres formas de firma que el SII espera no se reparten así: hay
 *   una que apunta a un `ID` y aun así declara el transform envolvente.
 */
function construirSignedInfo(id: string | null, digest: string, transform: string): string {
  return (
    '<SignedInfo>' +
    `<CanonicalizationMethod Algorithm="${C14N}" />` +
    `<SignatureMethod Algorithm="${RSA_SHA1}" />` +
    `<Reference URI="${id === null ? '' : `#${id}`}">` +
    `<Transforms><Transform Algorithm="${transform}" /></Transforms>` +
    `<DigestMethod Algorithm="${SHA1}" />` +
    `<DigestValue>${digest}</DigestValue>` +
    '</Reference>' +
    '</SignedInfo>'
  );
}

/**
 * El `<KeyInfo>` lleva la clave pública dos veces: suelta y dentro del
 * certificado. No es redundancia nuestra, es lo que el SII espera.
 */
function construirKeyInfo(certificadoPem: string): string {
  const certificado = forge.pki.certificateFromPem(certificadoPem);
  const publica = certificado.publicKey as forge.pki.rsa.PublicKey;
  return (
    '<KeyInfo><KeyValue><RSAKeyValue>' +
    `<Modulus>${enBase64(publica.n)}</Modulus>` +
    `<Exponent>${enBase64(publica.e)}</Exponent>` +
    '</RSAKeyValue></KeyValue>' +
    `<X509Data><X509Certificate>${cuerpoDelCertificado(certificadoPem)}</X509Certificate></X509Data>` +
    '</KeyInfo>'
  );
}

/**
 * Canonicalización acotada A PROPÓSITO.
 *
 * Una c14n completa hace muchas cosas: ordenar atributos, resolver espacios de
 * nombres, expandir etiquetas vacías, normalizar saltos. Acá solo se hacen dos,
 * y se puede porque el XML que se firma lo generamos NOSOTROS y sabemos que:
 *
 *  - no tiene comentarios ni instrucciones de proceso,
 *  - no declara espacios de nombres dentro del documento,
 *  - tiene un solo atributo (`ID`), así que no hay orden que resolver,
 *  - ya escapa `&`, `<` y `>` en los textos.
 *
 * Si alguna de esas deja de ser cierta, esto deja de servir y hay que traer una
 * implementación completa. Por eso está acotado y con nombre propio, en vez de
 * llamarse `c14n` y aparentar más de lo que hace.
 */
export function canonicalizar(xml: string, heredados: EspacioDeNombres[] = []): string {
  const normalizado = xml
    // Lo que de verdad importa: el documento viaja con \r\n y se firma con \n.
    .replace(/\r\n/g, '\n')
    // Las etiquetas vacías van expandidas en la forma canónica.
    .replace(/<([A-Za-z][\w.:-]*)((?:\s[^<>]*?)?)\s*\/>/g, '<$1$2></$1>');

  return heredados.length === 0 ? normalizado : conHeredados(normalizado, heredados);
}

/**
 * Un espacio de nombres que el fragmento hereda de un elemento que quedó
 * afuera. `prefijo` vacío es el espacio de nombres por defecto (`xmlns=`).
 */
export interface EspacioDeNombres {
  prefijo: string;
  uri: string;
}

/**
 * POR QUÉ HACE FALTA INYECTARLOS.
 *
 * Al firmar el sobre se canonicaliza el `<SetDTE>` SUELTO, pero ese elemento
 * vive dentro de un `<EnvioBOLETA>` que declara dos espacios de nombres. La
 * canonicalización inclusiva obliga a que el elemento de arriba del fragmento
 * los declare él mismo, porque si no el texto canónico no describiría el mismo
 * documento.
 *
 * El orden NO es libre: las declaraciones van antes que los atributos, la del
 * espacio por defecto va primera, y las demás en orden alfabético por prefijo.
 * Un orden distinto da otro texto, otro resumen y una firma que no valida.
 *
 * Si el elemento ya declara uno de ellos, gana el suyo y no se toca.
 */
function conHeredados(xml: string, heredados: EspacioDeNombres[]): string {
  const apertura = xml.match(/<([A-Za-z][\w.:-]*)((?:\s[^<>]*)?)>/);
  if (!apertura) return xml;

  const [completa, nombre, atributos] = apertura;
  const yaDeclarados = atributos ?? '';

  const declaraciones = [...heredados]
    .sort((a, b) => a.prefijo.localeCompare(b.prefijo))
    .filter((ns) => !yaDeclarados.includes(ns.prefijo === '' ? 'xmlns=' : `xmlns:${ns.prefijo}=`))
    .map((ns) => (ns.prefijo === '' ? ` xmlns="${ns.uri}"` : ` xmlns:${ns.prefijo}="${ns.uri}"`))
    .join('');

  return xml.replace(completa, `<${nombre}${declaraciones}${yaDeclarados}>`);
}

function resumenBase64(texto: string): string {
  const resumen = forge.md.sha1.create();
  resumen.update(texto, 'utf8');
  return forge.util.encode64(resumen.digest().bytes());
}

/** Un entero grande, en los bytes crudos que espera XMLDSig. */
function enBase64(numero: forge.jsbn.BigInteger): string {
  let hex = numero.toString(16);
  if (hex.length % 2 === 1) hex = `0${hex}`;
  return forge.util.encode64(forge.util.hexToBytes(hex));
}

/** El certificado sin las líneas de PEM y sin saltos. */
function cuerpoDelCertificado(pem: string): string {
  return pem
    .replace(/-----BEGIN CERTIFICATE-----/, '')
    .replace(/-----END CERTIFICATE-----/, '')
    .replace(/\s+/g, '');
}
