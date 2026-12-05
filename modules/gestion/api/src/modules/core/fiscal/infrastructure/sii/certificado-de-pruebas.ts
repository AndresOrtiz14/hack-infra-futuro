import * as forge from 'node-forge';

/**
 * ARMA UN CERTIFICADO `.pfx` DE JUGUETE, en memoria.
 *
 * Los tests del lector de certificados necesitan archivos `.pfx` de verdad, con
 * la estructura real que trae uno del SII. Se generan acá en vez de guardarlos
 * como archivos por dos razones, y las dos importan:
 *
 * 1. `.gitignore` bloquea `*.pfx` y `*.p12` a propósito, para que un
 *    certificado REAL no entre nunca al repositorio ni por accidente. Guardar
 *    fixtures obligaría a hacerle una excepción a esa regla, que es justo la
 *    que no hay que tocar.
 * 2. Sin archivos binarios versionados, el CI no depende de tener OpenSSL ni de
 *    que alguien se acuerde de regenerarlos cuando venzan.
 *
 * Vive en `src/` y no en `test/` porque lo usan los tests unitarios (que solo
 * ven `src/`) y los de integración por HTTP. No se importa desde ningún camino
 * de producción.
 */
export interface CertificadoDeJuguete {
  pfx: Buffer;
  password: string;
}

/** Claves cortas: es un certificado desechable y generar 2048 bits en JS tarda segundos. */
const BITS = 1024;

export function armarCertificadoDePruebas(opciones: {
  /** El RUT que va en el campo `serialNumber` del sujeto, como en Chile. */
  rut: string;
  /** El nombre del titular. */
  nombre: string;
  password?: string;
  /** Por defecto vence en un año. Se puede pedir uno ya vencido. */
  diasDeVigencia?: number;
  /** Desde cuándo vale (`notBefore`). Por defecto el 01-01-2020. */
  validoDesde?: Date;
  /** Los archivos que NO sirven para firmar, para probar que se rechazan. */
  sinLlave?: boolean;
  /** Trae una llave privada, pero de otro par: no abre su certificado. */
  conLlaveDeOtro?: boolean;
  /**
   * Agrega, ANTES del suyo, el certificado de otra persona sin su llave. Es el
   * archivo en que los datos podían salir de uno y la firma usar el otro.
   */
  otroCertificadoAntes?: { rut: string; nombre: string; diasDeVigencia?: number };
}): CertificadoDeJuguete {
  const password = opciones.password ?? 'secreto123';
  const claves = forge.pki.rsa.generateKeyPair(BITS);
  const certificado = armar(claves, opciones);

  const certificados = [certificado];
  if (opciones.otroCertificadoAntes) {
    certificados.unshift(armar(forge.pki.rsa.generateKeyPair(BITS), opciones.otroCertificadoAntes));
  }
  const llave = opciones.sinLlave
    ? null
    : opciones.conLlaveDeOtro
      ? forge.pki.rsa.generateKeyPair(BITS).privateKey
      : claves.privateKey;

  const p12 = forge.pkcs12.toPkcs12Asn1(llave, certificados, password);
  const der = forge.asn1.toDer(p12).getBytes();
  return { pfx: Buffer.from(der, 'binary'), password };
}

function armar(
  claves: forge.pki.rsa.KeyPair,
  opciones: { rut: string; nombre: string; diasDeVigencia?: number; validoDesde?: Date },
): forge.pki.Certificate {
  const certificado = forge.pki.createCertificate();

  certificado.publicKey = claves.publicKey;
  certificado.serialNumber = '0A1B2C3D4E5F';
  certificado.validity.notBefore = opciones.validoDesde ?? new Date(2020, 0, 1);
  certificado.validity.notAfter = new Date(
    Date.now() + (opciones.diasDeVigencia ?? 365) * 24 * 60 * 60 * 1000,
  );

  const sujeto = [
    { name: 'commonName', value: opciones.nombre },
    { name: 'countryName', value: 'CL' },
    // Acá va el RUT en los certificados chilenos de verdad.
    { name: 'serialNumber', value: opciones.rut },
  ];
  certificado.setSubject(sujeto);
  certificado.setIssuer([{ name: 'commonName', value: 'E-Sign de Pruebas' }, { name: 'organizationName', value: 'E-Sign de Pruebas' }]);
  certificado.sign(claves.privateKey);
  return certificado;
}
