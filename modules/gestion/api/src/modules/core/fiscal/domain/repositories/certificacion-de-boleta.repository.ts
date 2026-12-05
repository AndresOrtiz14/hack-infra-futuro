import { CertificacionDeBoleta } from '../entities/certificacion-de-boleta.entity';

/** La certificación de un negocio, vista desde la consola de la plataforma. */
export interface CertificacionDeUnNegocio {
  negocioId: string;
  certificacion: CertificacionDeBoleta;
}

/**
 * La certificación de boleta de cada negocio: una por negocio.
 *
 * El archivo de folios de prueba va aparte y CIFRADO: adentro trae la llave con
 * que se timbran esos folios. Tampoco vive en la tabla de folios del negocio, a
 * propósito: esa tabla alimenta la emisión de verdad, y un folio de prueba
 * colado ahí timbraría ventas reales con un número sin valor tributario.
 */
export abstract class CertificacionDeBoletaRepository {
  /** La del negocio activo, o `null` si nunca empezó. */
  abstract buscar(): Promise<CertificacionDeBoleta | null>;

  abstract guardar(certificacion: CertificacionDeBoleta): Promise<void>;

  /** Guarda el archivo de folios de prueba del negocio activo, cifrado. */
  abstract guardarFoliosDePrueba(certificacion: CertificacionDeBoleta, cafXml: string): Promise<void>;

  /** El archivo de folios de prueba del negocio activo, descifrado, o `null`. */
  abstract abrirFoliosDePrueba(): Promise<string | null>;

  /** Las de todos los negocios, para la consola de la plataforma. */
  abstract listarDeTodosLosNegocios(): Promise<CertificacionDeUnNegocio[]>;

  /**
   * Cuántos negocios ya emiten boletas por HiGestio (tienen folios de boleta de
   * producción). Es la cuenta rumbo a los diez que pide el SII para ser
   * Proveedor Autorizado de Boleta.
   */
  abstract contarNegociosQueEmitenBoletas(): Promise<number>;
}
