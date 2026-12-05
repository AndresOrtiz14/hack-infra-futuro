import { DocumentoTributario } from '../entities/documento-tributario.entity';

export interface ArchivoParaElReceptor {
  nombre: string;
  contenido: Buffer;
  tipo: string;
}

/** Lo que lleva el correo: el sobre de intercambio con el XML, y el PDF para leerlo. */
export interface PaqueteParaElReceptor {
  xml: ArchivoParaElReceptor;
  /** `null` si el papel no se pudo armar: el XML es lo que exige la ley y sale igual. */
  pdf: ArchivoParaElReceptor | null;
}

/**
 * ARMA LO QUE SE LE MANDA AL CLIENTE: el sobre `EnvioDTE` firmado, dirigido a
 * él, con el documento adentro tal como lo recibió el SII, y su PDF.
 */
export abstract class PaqueteParaElReceptorPort {
  abstract armar(dte: DocumentoTributario, ahora: Date): Promise<PaqueteParaElReceptor>;
}
