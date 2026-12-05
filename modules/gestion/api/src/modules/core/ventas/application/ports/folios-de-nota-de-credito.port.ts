/**
 * ¿HAY CON QUÉ EMITIR UNA NOTA DE CRÉDITO ANTE EL SII?
 *
 * La nota mueve la plata y la mercadería al emitirse, en el acto, y el
 * documento sale después. Sin folios de nota de crédito (tipo 61) el documento
 * no sale nunca: la plata ya se devolvió, el SII sigue viendo la venta entera y
 * el contador resta una nota que no existe. Por eso se pregunta ANTES de emitir.
 *
 * Los folios son de fiscal; ventas solo pregunta por este puerto.
 */
export abstract class FoliosDeNotaDeCreditoPort {
  /**
   * `true` si el negocio no emite al SII (no le hacen falta) o si tiene folios
   * de nota de crédito vigentes y con saldo.
   */
  abstract alcanzanParaEmitir(): Promise<boolean>;
}
