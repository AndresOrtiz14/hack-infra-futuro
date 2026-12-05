/**
 * ¿ESTE ARCHIVO DE FOLIOS LO FIRMÓ EL SII?
 *
 * El archivo de folios (CAF) trae la autorización (`<DA>`) firmada por el SII
 * (`<FRMA>`), con una llave que el SII identifica con un número (`<IDK>`): 100
 * la del ambiente de pruebas, 300 la de producción. Revisar esa firma sin
 * conexión dice si el archivo salió del SII tal cual o si alguien lo armó o lo
 * tocó después.
 *
 * - `valida`: el SII lo firmó y nadie lo cambió.
 * - `invalida`: no lo firmó el SII, o se modificó después.
 * - `sin_llave`: el archivo dice una llave que no conocemos (ni la 100 ni la
 *   300). Emitiendo de verdad, eso tampoco se carga (01-12-2026): el SII firma
 *   con una de esas dos, y aceptarla era dejar pasar cualquier archivo con
 *   solo cambiarle el `<IDK>`.
 */
export abstract class FirmaDelSiiEnLosFoliosPort {
  abstract revisar(xml: string): 'valida' | 'invalida' | 'sin_llave';

  /**
   * ¿El archivo trae la llave privada (`<RSASK>`) y es la pareja de la pública
   * que firmó el SII (`<RSAPK>` dentro del `<DA>`)? Con ella se timbra cada
   * documento, y el SII revisa el timbre con la pública: sin llave, o con otra,
   * cada boleta sale con un timbre que el SII rechaza.
   */
  abstract llavePrivadaCalza(xml: string): boolean;
}
