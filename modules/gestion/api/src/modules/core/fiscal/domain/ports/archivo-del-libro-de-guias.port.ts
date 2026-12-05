import { LineaDelLibroDeGuias, ResumenDelLibroDeGuias } from '../libro-de-guias';
import { EmisorFiscal } from '../datos-dte-origen';

/**
 * EL ARCHIVO DEL LIBRO DE GUÍAS, en el formato del SII (`LibroGuia_v10.xsd`) y
 * firmado con el certificado del negocio, que es como se entrega.
 */
export abstract class ArchivoDelLibroDeGuiasPort {
  abstract armar(partes: {
    emisor: EmisorFiscal;
    /** 'AAAA-MM'. */
    periodo: string;
    folioNotificacion: number;
    resumen: ResumenDelLibroDeGuias;
    lineas: LineaDelLibroDeGuias[];
    momento: Date;
  }): Promise<string>;
}
