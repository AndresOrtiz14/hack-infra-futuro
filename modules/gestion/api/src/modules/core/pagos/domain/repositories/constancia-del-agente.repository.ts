/** Una constancia ya revisada, tal como llegó. */
export interface ConstanciaGuardada {
  firmado: string;
  firma: string;
  recibidaEl: Date;
}

/**
 * LAS CONSTANCIAS DE LOS COBROS POR EL AGENTE (28-10-2026), una por intento.
 * Es lo que el adaptador de Getnet lee cuando se le pregunta cómo va un cobro.
 * Solo se guardan las que ya pasaron la revisión de la firma.
 */
export abstract class ConstanciaDelAgenteRepository {
  abstract deIntento(intentoId: string): Promise<ConstanciaGuardada | null>;
  /** Guarda la primera: una segunda para el mismo intento no la pisa (el agente firma una sola por cobro). */
  abstract guardar(intentoId: string, constancia: ConstanciaGuardada): Promise<void>;
}
