/**
 * PREGUNTARLE AL SII SI UN RUT EXISTE.
 *
 * El dígito verificador solo prueba que el número está bien escrito, no que sea
 * de alguien. La única fuente que sabe quién existe es el SII, y publica abierto
 * el padrón de contribuyentes autorizados a emitir documentos electrónicos: se
 * consulta por RUT, sin clave y sin costo, y devuelve la razón social.
 *
 * Es un PUERTO y no una llamada directa por dos razones concretas: los tests no
 * pueden depender de que el SII esté arriba, y el día que esa consulta cambie
 * de forma (es una página web del SII, no un contrato versionado) se reemplaza
 * el adaptador sin tocar el resto.
 */
export interface DatosDelPadron {
  /** Si el RUT figura como contribuyente autorizado a emitir documentos. */
  autorizado: boolean;
  /** La razón social como la tiene el SII, cuando figura. */
  razonSocial: string | null;
  /** Los códigos de DTE que tiene autorizados (33, 39, 61...). Vacío si ninguno. */
  documentosAutorizados: number[];
}

export abstract class PadronDeContribuyentesPort {
  /**
   * Consulta el padrón. Devuelve `null` cuando NO se pudo preguntar (el SII no
   * responde, hay un timeout, cambió la página). Es distinto de "no figura":
   * uno es una respuesta y el otro es no tener respuesta, y la pantalla los
   * dice distinto.
   */
  abstract consultar(rut: string): Promise<DatosDelPadron | null>;
}
