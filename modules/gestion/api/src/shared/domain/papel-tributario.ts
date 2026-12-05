/**
 * CÓMO SE LLAMA EL DOCUMENTO EN EL PAPEL, Y SI ESE PAPEL ES LA REPRESENTACIÓN
 * IMPRESA DE UN DTE.
 *
 * POR QUÉ VIVE ACÁ Y NO ADENTRO DEL GENERADOR DEL PDF: es la misma regla que
 * aplica el ticket que se imprime desde el navegador (`lib/papel-tributario.ts`
 * en el front). Estaba escrita dos veces, y dos copias se desincronizan: el
 * ticket se corrigió y el PDF de 80 mm siguió titulando "BOLETA N° 1007", que no
 * es ninguno de los nombres del SII. El PDF es el papel que el comerciante manda
 * por WhatsApp, así que el error viajaba con el cliente.
 *
 * LO QUE EL SII EXIGE IMPRESO sale de su formato de boletas electrónicas
 * (versión 4.00, columna "I"): el tipo de documento EN PALABRAS, el folio, la
 * fecha, el RUT y la razón social del emisor, el detalle, el IVA, el total y la
 * leyenda "Verifique en www.sii.cl".
 *
 * EL TIMBRE IMPRESO ES OPCIONAL desde el 1 de enero de 2026 (Res. Ex. SII
 * N° 207, de 2025). Dentro del XML sigue siendo obligatorio, y eso es lo que
 * recibe el SII. De ahí sale la regla que más se equivocaba: lo que convierte al
 * papel en la representación impresa del documento es EL FOLIO, no el timbre. Un
 * papel con folio que se declara "comprobante de cortesía" manda al comprador a
 * buscar otro documento que no existe.
 */

/**
 * El formato del SII pide el tipo de documento "traduciendo el código a
 * palabras". "BOLETA" a secas no es ninguno de sus nombres.
 *
 * NO SE REUSA `TipoDte.descripcion()` a propósito: esa descripción es para la
 * pantalla ("Boleta exenta electrónica") y estos son los nombres del formato
 * impreso, que no son los mismos ni en el texto ni en las mayúsculas.
 */
const NOMBRE_DEL_SII: Record<number, string> = {
  33: 'FACTURA ELECTRÓNICA',
  34: 'FACTURA NO AFECTA O EXENTA ELECTRÓNICA',
  39: 'BOLETA ELECTRÓNICA',
  41: 'BOLETA NO AFECTA O EXENTA ELECTRÓNICA',
  52: 'GUÍA DE DESPACHO ELECTRÓNICA',
  56: 'NOTA DE DÉBITO ELECTRÓNICA',
  61: 'NOTA DE CRÉDITO ELECTRÓNICA',
};

export interface DatosDelPapel {
  /** 'boleta', 'factura' o 'ticket', que es el comprobante interno. */
  tipoDocumento: string;
  /** Código del SII del documento (39, 41, 33, 34), cuando la venta ya tiene uno. */
  tipoDte?: number | null;
  /** Folio autorizado por el SII. */
  folio: number | null;
  /** Número interno de la venta. */
  correlativo: number | null;
  /** Si el timbre ya está listo para dibujarlo en el papel. */
  hayTimbre?: boolean;
}

export interface PiezasDelPapel {
  /** El nombre del documento en palabras, como lo pide el SII. */
  titulo: string;
  /** "N° 1234" con el folio, "N° 42" con el correlativo en el comprobante interno, o nada. */
  numero: string | null;
  /** Documento tributario que todavía no tiene folio. */
  folioPendiente: boolean;
  /**
   * ESTE papel es el documento, no un comprobante de cortesía.
   *
   * Lo decide el folio y no el timbre: con folio el DTE ya existe, y el timbre
   * impreso es opcional desde 2026.
   */
  esRepresentacionImpresa: boolean;
  conTimbre: boolean;
  /** La leyenda "Verifique en www.sii.cl". */
  conLeyendaSii: boolean;
}

export function piezasDelPapel(datos: DatosDelPapel): PiezasDelPapel {
  if (datos.tipoDocumento === 'ticket') {
    return {
      titulo: 'COMPROBANTE INTERNO',
      // `N°` a secas, como cualquier papel. Cada tipo numera por su cuenta y el
      // mismo número existe en los dos, pero lo que los distingue es el título
      // ("COMPROBANTE INTERNO"), que se lee; el viejo prefijo `NI°` nadie lo
      // entendía.
      numero: datos.correlativo != null ? `N° ${datos.correlativo}` : null,
      folioPendiente: false,
      esRepresentacionImpresa: false,
      conTimbre: false,
      conLeyendaSii: false,
    };
  }

  // El número de un documento tributario es el FOLIO y nada más: imprimir
  // "BOLETA N° 42" con el correlativo haría pasar por boleta un número que el
  // SII no conoce.
  const conFolio = datos.folio != null;
  // Sin código del SII no se puede saber si la boleta es afecta o exenta, así
  // que se cae al tipo comercial en mayúsculas. Solo pasa antes de que el
  // documento exista, y ahí el papel además dice que el folio está pendiente.
  const nombre = datos.tipoDte != null ? NOMBRE_DEL_SII[datos.tipoDte] : undefined;
  return {
    titulo: nombre ?? datos.tipoDocumento.toUpperCase(),
    numero: conFolio ? `N° ${datos.folio}` : null,
    folioPendiente: !conFolio,
    esRepresentacionImpresa: conFolio,
    conTimbre: conFolio && Boolean(datos.hayTimbre),
    // La leyenda va con el folio, haya timbre o no: es lo que le dice al
    // comprador dónde verificar su boleta.
    conLeyendaSii: conFolio,
  };
}
