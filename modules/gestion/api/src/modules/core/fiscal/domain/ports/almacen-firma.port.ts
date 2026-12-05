import { CertificadoDigital } from '../entities/certificado-digital.entity';

/**
 * Track G3: `pfx` es el contenido BINARIO del archivo .pfx (`Buffer`), no una
 * representación ya codificada — cada adapter que arme un payload HTTP decide
 * si lo manda como base64 (ej. `pfx.toString('base64')`) u otra forma; el
 * puerto no impone la codificación de transporte.
 */
export interface CredencialesFirma {
  pfx: Buffer;
  password: string;
  rutTitular: string;
}

/**
 * Puerto para recuperar la contraseña del certificado digital y su archivo
 * .pfx. El adapter real (Track G3) lee ambos de variables de entorno (path a
 * archivo o base64 inline) o un secret manager — NUNCA desde la base de datos
 * ni hardcodeado. Si falta la configuración, el adapter debe lanzar una
 * excepción clara (nunca devolver un `Buffer` vacío o un valor dummy en
 * silencio: firmar con un PFX vacío/de prueba en producción sería un fallo
 * fiscal grave y difícil de detectar).
 */
export abstract class AlmacenFirmaPort {
  /**
   * Recupera las credenciales para el certificado indicado.
   * @param certificado Certificado del cual obtener el secreto
   */
  abstract obtenerCredenciales(certificado: CertificadoDigital): Promise<CredencialesFirma>;
}
