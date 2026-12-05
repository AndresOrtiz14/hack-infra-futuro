import { createPrivateKey, createPublicKey, verify } from 'node:crypto';
import { FirmaDelSiiEnLosFoliosPort } from '../../domain/ports/firma-del-sii-en-los-folios.port';
import { autorizacionDelCaf, datoDeLaAutorizacion } from '../../domain/autorizacion-del-caf';

/**
 * LAS LLAVES PÚBLICAS CON QUE EL SII FIRMA LOS ARCHIVOS DE FOLIOS.
 *
 * Son certificados públicos del SII (los mismos que publica LibreDTE en
 * `resources/certificates/100.cer` y `300.cer`). Que vencieran en 2004 no
 * importa: el SII los sigue usando para firmar la autorización de los folios, y
 * lo que se usa acá es solo la llave. Se comprobaron el 24-10-2026 contra tres
 * archivos reales bajados del SII: dos de pruebas de GESTIO SPA (IDK 100, 10 y
 * 11-09-2026) y uno de producción de un cliente (IDK 300, 13-09-2026). Con una
 * llave equivocada ninguna de esas firmas habría validado.
 */
export const LLAVES_DEL_SII: Readonly<Record<string, string>> = {
  '100': `-----BEGIN CERTIFICATE-----
MIICTzCCAfmgAwIBAwIBZDANBgkqhkiG9w0BAQQFADCBrzELMAkGA1UEBhMCQ0wx
CzAJBgNVBAgTAkNTMQswCQYDVQQHEwJDczEnMCUGA1UEChMeU2VydmljaW8gZGUg
SW1wdWVzdG9zIEludGVybm9zMRkwFwYDVQQLExBPZmljaW5hIEludGVybmV0MScw
JQYDVQQDEx5TZXJ2aWNpbyBkZSBJbXB1ZXN0b3MgSW50ZXJub3MxGTAXBgkqhkiG
9w0BCQEWCnNpaUBzaWkuY2wwHhcNMDMwNDI5MjAxNDA1WhcNMDQwNDIzMjAxNDA1
WjCBrzELMAkGA1UEBhMCQ0wxCzAJBgNVBAgTAkNTMQswCQYDVQQHEwJDczEnMCUG
A1UEChMeU2VydmljaW8gZGUgSW1wdWVzdG9zIEludGVybm9zMRkwFwYDVQQLExBP
ZmljaW5hIEludGVybmV0MScwJQYDVQQDEx5TZXJ2aWNpbyBkZSBJbXB1ZXN0b3Mg
SW50ZXJub3MxGTAXBgkqhkiG9w0BCQEWCnNpaUBzaWkuY2wwXDANBgkqhkiG9w0B
AQEFAANLADBIAkEAyPvwDcshpVAApYVSLF3lKKc+DOFswDqx5ep95LKigRHjUvrv
jct9UeNJq9SxBdzU9nz54TEVBYyfAVQpG4xxUwIDAQABMA0GCSqGSIb3DQEBBAUA
A0EADvJX1C7hUFD2Eq9jNZpeJ/YBOZx1SBmAHSeXud6fTw98+AR4X3YDmzO9D4Kd
hEFi3NK4anpjiPOKbA8fBWyyBA==
-----END CERTIFICATE-----`,
  '300': `-----BEGIN CERTIFICATE-----
MIICUDCCAfqgAwIBAwICASwwDQYJKoZIhvcNAQEEBQAwga8xCzAJBgNVBAYTAkNM
MQswCQYDVQQIEwJDUzELMAkGA1UEBxMCQ3MxJzAlBgNVBAoTHlNlcnZpY2lvIGRl
IEltcHVlc3RvcyBJbnRlcm5vczEZMBcGA1UECxMQT2ZpY2luYSBJbnRlcm5ldDEn
MCUGA1UEAxMeU2VydmljaW8gZGUgSW1wdWVzdG9zIEludGVybm9zMRkwFwYJKoZI
hvcNAQkBFgpzaWlAc2lpLmNsMB4XDTAzMDQyOTE5MDUzOVoXDTA0MDQyMzE5MDUz
OVowga8xCzAJBgNVBAYTAkNMMQswCQYDVQQIEwJDUzELMAkGA1UEBxMCQ3MxJzAl
BgNVBAoTHlNlcnZpY2lvIGRlIEltcHVlc3RvcyBJbnRlcm5vczEZMBcGA1UECxMQ
T2ZpY2luYSBJbnRlcm5ldDEnMCUGA1UEAxMeU2VydmljaW8gZGUgSW1wdWVzdG9z
IEludGVybm9zMRkwFwYJKoZIhvcNAQkBFgpzaWlAc2lpLmNsMFwwDQYJKoZIhvcN
AQEBBQADSwAwSAJBAJ3uv8XuvZbfTHz1Pxv6Fdhdc+8ExnGPjAez94Xv7nXntO9a
OuB5wyZakA5F9gKJCvb7T6+iuNaTj38BHDWFszUCAwEAATANBgkqhkiG9w0BAQQF
AANBADwwaIImb++eEe830oyQMId7PohaWrVuon3e0HkrOxobY+QTAC2L+qF52x5Y
E/nZkFKL+BcTxGCY8ybYT96PhrI=
-----END CERTIFICATE-----`,
};

/**
 * Revisa la firma del SII en un archivo de folios, sin conexión.
 *
 * LO QUE SE FIRMA ES LA AUTORIZACIÓN APLANADA: el `<DA>` sin los espacios ni
 * saltos de línea entre etiquetas, en ISO-8859-1. Tal como viene en el
 * archivo (con sus saltos de línea) la firma no valida; así lo comprobaron los
 * tres archivos reales.
 */
export class FirmaDelSiiEnLosFolios extends FirmaDelSiiEnLosFoliosPort {
  constructor(private readonly llaves: Readonly<Record<string, string>> = LLAVES_DEL_SII) {
    super();
  }

  revisar(xml: string): 'valida' | 'invalida' | 'sin_llave' {
    // La llave, el texto firmado y los datos salen del MISMO `<DA>` (01-12-2026).
    const autorizacion = autorizacionDelCaf(xml);
    if (autorizacion === null) return 'invalida';
    const idk = datoDeLaAutorizacion(autorizacion, 'IDK');
    const llave = idk !== undefined ? this.llaves[idk] : undefined;
    if (llave === undefined) return 'sin_llave';
    const firma = /<FRMA[^>]*>([^<]*)<\/FRMA>/.exec(xml)?.[1];
    if (firma === undefined || firma.trim() === '') return 'invalida';
    try {
      const aplanada = autorizacion.replace(/>\s+</g, '><').trim();
      return verify(
        'sha1',
        Buffer.from(aplanada, 'latin1'),
        createPublicKey(llave),
        Buffer.from(firma.replace(/\s/g, ''), 'base64'),
      )
        ? 'valida'
        : 'invalida';
    } catch {
      return 'invalida';
    }
  }

  /**
   * La llave privada de `<RSASK>` tiene el mismo módulo y exponente que la
   * pública del `<DA>` (`<RSAPK><M>` y `<E>`, en base64). Nada de la llave se
   * registra ni sale en un error: con ella se timbran folios del contribuyente.
   */
  llavePrivadaCalza(xml: string): boolean {
    const autorizacion = autorizacionDelCaf(xml);
    const privadas = xml.match(/<RSASK>([\s\S]*?)<\/RSASK>/g) ?? [];
    if (autorizacion === null || privadas.length !== 1) return false;
    const modulo = datoDeLaAutorizacion(autorizacion, 'M');
    const exponente = datoDeLaAutorizacion(autorizacion, 'E');
    if (modulo === undefined || exponente === undefined) return false;
    try {
      const pem = privadas[0].replace(/<\/?RSASK>/g, '').trim();
      const jwk = createPrivateKey(pem).export({ format: 'jwk' });
      if (jwk.n === undefined || jwk.e === undefined) return false;
      return (
        mismoNumero(Buffer.from(jwk.n, 'base64url'), Buffer.from(modulo, 'base64')) &&
        mismoNumero(Buffer.from(jwk.e, 'base64url'), Buffer.from(exponente, 'base64'))
      );
    } catch {
      return false;
    }
  }
}

/** Dos enteros grandes en bytes, sin los ceros de adelante. */
function mismoNumero(a: Buffer, b: Buffer): boolean {
  const x = sinCerosAdelante(a);
  return x.length > 0 && x.equals(sinCerosAdelante(b));
}

function sinCerosAdelante(bytes: Buffer): Buffer {
  let inicio = 0;
  while (inicio < bytes.length && bytes[inicio] === 0) inicio++;
  return bytes.subarray(inicio);
}
