/**
 * LO QUE LE FALTA A UN NEGOCIO PARA EMITIR, en el orden en que se hace: primero
 * los datos del emisor, después el certificado digital y al final los folios
 * (pedirlos exige el certificado).
 */
export type FaltanteFiscal = 'emisor' | 'certificado' | 'folios';

/**
 * ¿ESTE NEGOCIO TIENE CON QUÉ EMITIR?
 *
 * Tenancy es dueño del interruptor `fiscal`, pero no sabe nada de certificados
 * ni de folios: eso lo sabe fiscal. Antes el interruptor se podía encender sin
 * nada, y desde ese momento cada venta fallaba al emitir. Tenancy pregunta por
 * este puerto y fiscal contesta desde su infraestructura, igual que identidad
 * contesta `AdminInicialPort`.
 */
export abstract class PreparacionFiscalPort {
  /** Lo que le falta al negocio para emitir. Vacío = puede emitir. */
  abstract faltantes(tenantId: string): Promise<FaltanteFiscal[]>;
}
