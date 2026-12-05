import { CertificadoDigital } from '../entities/certificado-digital.entity';

/**
 * Puerto de persistencia del certificado digital. `vigente` devuelve el
 * certificado utilizable a `hoy` para firmar (o null si el único que hay
 * venció: hay que renovarlo antes de emitir).
 */
export abstract class CertificadoRepository {
  abstract guardar(certificado: CertificadoDigital): Promise<void>;
  /** Retorna todos los certificados (para revisión de vencimientos) */
  abstract listar(): Promise<CertificadoDigital[]>;
  /**
   * Guarda SOLO hasta qué aviso de vencimiento se le dio a este certificado, y
   * los eventos de la revisión. Un UPDATE de esa columna y nada más: la
   * revisión diaria trabaja sobre una foto y no puede volver a escribir (ni
   * resucitar) un certificado que el dueño cambió mientras tanto.
   */
  abstract guardarAlertaVencimiento(certificado: CertificadoDigital): Promise<void>;
  /** Certificado vigente a `hoy` para firmar DTE, o null si no hay. */
  abstract vigente(hoy: Date): Promise<CertificadoDigital | null>;

  /**
   * Deja UN SOLO certificado en el negocio y bota los demás.
   *
   * Subir el certificado creaba una fila nueva cada vez, y como el archivo
   * cifrado vive en esa misma fila, el negocio terminaba con varias: una con
   * firma y otras vacías. La búsqueda podía quedarse con la vacía y entonces no
   * se podía emitir, con un error que no explicaba nada.
   *
   * SE LLAMA AL FINAL, nunca antes. El certificado se guarda en dos pasos: la
   * fila primero y el archivo cifrado después. Si botáramos el certificado
   * viejo al empezar, un fallo en el segundo paso dejaría al negocio sin
   * ninguno con qué firmar, en el peor momento posible, que es justo cuando
   * está renovando. Botamos lo anterior recién cuando lo nuevo sirve.
   *
   * Si el que se queda ya no está (otra carga del mismo negocio, al mismo
   * tiempo, terminó primero y lo botó), no borra nada y lanza
   * `CertificadoCargadoAlMismoTiempoException`. Así dos cargas a la vez dejan
   * una, nunca ninguna.
   */
  abstract descartarLosOtros(idQueSeQueda: string): Promise<void>;
}

/** Token para el futuro DI de Nest. */

