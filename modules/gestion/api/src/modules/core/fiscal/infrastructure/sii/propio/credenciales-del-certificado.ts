import * as forge from 'node-forge';
import { CertificadoNoLegibleException } from '../../../fiscal.exceptions';
import { type CredencialesDeFirma } from './xmldsig.firmador';

/**
 * SACAR DEL `.pfx` LO QUE HACE FALTA PARA FIRMAR.
 *
 * Esto es distinto de `certificado-pfx.parser`, que está al lado y a propósito
 * NO devuelve la llave: ese lee los datos públicos para mostrarlos en pantalla,
 * y no tiene por qué tocar el secreto. Este sí lo necesita, porque firmar es
 * literalmente usarlo.
 *
 * Por eso vive acá, junto a lo que firma, y no junto a lo que muestra.
 *
 * EL ERROR QUE HAY QUE EVITAR: un `.pfx` normalmente trae MÁS DE UN
 * certificado, porque incluye la cadena de la autoridad que lo emitió. Si se
 * agarra el que no es, la firma sale con una llave que no corresponde al
 * certificado declarado, y el SII la rechaza sin decir por qué. Acá se emparejan
 * comparando la clave pública: el certificado bueno es el que la llave privada
 * abre.
 */
export function credencialesParaFirmar(pfx: Buffer, password: string): CredencialesDeFirma {
  const contenedor = abrir(pfx, password);
  const llave = llavePrivada(contenedor);
  const certificado = certificadoDeEsaLlave(contenedor, llave);

  return {
    llavePrivadaPem: forge.pki.privateKeyToPem(llave),
    certificadoPem: forge.pki.certificateToPem(certificado),
  };
}

function abrir(pfx: Buffer, password: string): forge.pkcs12.Pkcs12Pfx {
  try {
    const asn1 = forge.asn1.fromDer(forge.util.createBuffer(pfx.toString('binary')));
    return forge.pkcs12.pkcs12FromAsn1(asn1, password);
  } catch (error) {
    // Las dos causas se ven igual desde afuera y hay que decirlas juntas: quien
    // subió el archivo no sabe si se equivocó de archivo o de clave.
    throw new CertificadoNoLegibleException(
      `no pudimos abrirlo (¿es un archivo .pfx y la clave del certificado es la correcta?): ${
        error instanceof Error ? error.message : 'error desconocido'
      }`,
    );
  }
}

/**
 * La llave puede venir en cualquiera de dos bolsas según cómo la haya guardado
 * la autoridad: cifrada (lo habitual) o suelta. Hay que mirar las dos.
 */
function llavePrivada(contenedor: forge.pkcs12.Pkcs12Pfx): forge.pki.rsa.PrivateKey {
  const bolsas = [
    ...(contenedor.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[
      forge.pki.oids.pkcs8ShroudedKeyBag
    ] ?? []),
    ...(contenedor.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] ?? []),
  ];

  const llave = bolsas.map((b) => b.key).find((k) => k != null);
  if (!llave) {
    throw new CertificadoNoLegibleException(
      'el archivo trae el certificado pero no la llave privada, así que no sirve para firmar',
    );
  }
  return llave as forge.pki.rsa.PrivateKey;
}

/**
 * De todos los certificados del contenedor, el del titular es el que la llave
 * privada abre. Se comprueba por el módulo de la clave pública, que es la parte
 * que comparten llave y certificado.
 */
function certificadoDeEsaLlave(
  contenedor: forge.pkcs12.Pkcs12Pfx,
  llave: forge.pki.rsa.PrivateKey,
): forge.pki.Certificate {
  const bolsas = contenedor.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] ?? [];
  const certificados = bolsas
    .map((b) => b.cert)
    .filter((c): c is forge.pki.Certificate => c != null);

  if (certificados.length === 0) {
    throw new CertificadoNoLegibleException('el archivo no contiene ningún certificado');
  }

  const suyo = certificados.find((c) => {
    const publica = c.publicKey as forge.pki.rsa.PublicKey | undefined;
    return publica?.n != null && publica.n.compareTo(llave.n) === 0;
  });

  if (!suyo) {
    throw new CertificadoNoLegibleException(
      'la llave privada del archivo no corresponde a ninguno de sus certificados',
    );
  }
  return suyo;
}
