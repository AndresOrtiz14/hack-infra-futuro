/**
 * EL DOCUMENTO QUE EL SII ACEPTÓ, VISTO DESDE LA FICHA DEL NEGOCIO (F10 del
 * 12-11, hallazgo F5.12 del ciclo fiscal).
 *
 * Para sellar "RUT confirmado" no basta con que llegue un `dte.aceptado`: el
 * del SII de pruebas (o el simulado) no prueba nada, y el de un RUT emisor que
 * no es el del negocio tampoco. Esto dice en qué ambiente se timbró y con qué
 * RUT de emisor salió. `null` si no se encuentra.
 */
export interface DocumentoAceptadoPorElSii {
  /** 'produccion' o 'certificacion'; `null` en los de antes de que se guardara. */
  ambiente: string | null;
  rutEmisor: string | null;
}

export abstract class DocumentoAceptadoPorElSiiPort {
  abstract buscar(dteId: string): Promise<DocumentoAceptadoPorElSii | null>;
}
