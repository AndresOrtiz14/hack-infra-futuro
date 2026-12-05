import * as forge from 'node-forge';

/**
 * UN CAF DE JUGUETE, PARA PROBAR SIN GASTAR FOLIOS DE VERDAD.
 *
 * Tiene la forma exacta de uno del SII y una llave RSA generada al momento, así
 * que el timbre que sale de él es estructuralmente válido: se puede armar el
 * documento entero, firmarlo y validarlo contra el esquema.
 *
 * LO QUE NO ES: una autorización. El SII no lo firmó, así que un documento
 * timbrado con esto NO se puede emitir. Sirve para lo que estaba bloqueado
 * hasta ahora: construir y comprobar la FORMA de un tipo de documento cuyo CAF
 * todavía no se puede pedir, como la factura mientras falte la verificación de
 * actividades.
 *
 * Mismo criterio que `armarCertificadoDePruebas`, que ya existe al lado: la
 * alternativa era no poder probar nada hasta tener credenciales reales.
 */
export interface CafDePruebas {
  /** El XML completo, como el archivo que entrega el SII. */
  xml: string;
  rangoDesde: number;
  rangoHasta: number;
}

export function armarCafDePruebas(datos: {
  rutEmisor: string;
  razonSocial: string;
  tipoDte: number;
  desde?: number;
  hasta?: number;
}): CafDePruebas {
  const desde = datos.desde ?? 1;
  const hasta = datos.hasta ?? 20;

  // 512 bits es lo que usa el SII en los CAF de verdad, y acá además importa
  // que sea rápido: esto corre en scripts y pruebas, no en producción.
  const par = forge.pki.rsa.generateKeyPair({ bits: 512, e: 0x10001 });
  const privadaPem = forge.pki.privateKeyToPem(par.privateKey).replace(/\r\n/g, '\n');
  const publicaPem = forge.pki.publicKeyToPem(par.publicKey).replace(/\r\n/g, '\n');

  // El módulo y el exponente van en base64, como en el archivo del SII.
  const modulo = forge.util.encode64(
    forge.util.hexToBytes(par.publicKey.n.toString(16).padStart(128, '0')),
  );
  const exponente = forge.util.encode64(forge.util.hexToBytes('010001'));

  const da =
    `<DA><RE>${datos.rutEmisor}</RE><RS>${datos.razonSocial}</RS>` +
    `<TD>${datos.tipoDte}</TD><RNG><D>${desde}</D><H>${hasta}</H></RNG>` +
    `<FA>${new Date().toISOString().slice(0, 10)}</FA>` +
    `<RSAPK><M>${modulo}</M><E>${exponente}</E></RSAPK><IDK>100</IDK></DA>`;

  // La firma del SII sobre el <DA>. Acá la pone el juguete, así que NO prueba
  // nada ante el Servicio: está para que el archivo tenga todas sus partes.
  const md = forge.md.sha1.create();
  md.update(da, 'utf8');
  const firmaDelSii = forge.util.encode64(par.privateKey.sign(md));

  const xml =
    '<?xml version="1.0"?>\n<AUTORIZACION>\n<CAF version="1.0">\n' +
    `${da}\n<FRMA algoritmo="SHA1withRSA">${firmaDelSii}</FRMA>\n</CAF>\n` +
    `<RSASK>${privadaPem}</RSASK>\n\n<RSAPUBK>${publicaPem}</RSAPUBK>\n</AUTORIZACION>\n`;

  return { xml, rangoDesde: desde, rangoHasta: hasta };
}
