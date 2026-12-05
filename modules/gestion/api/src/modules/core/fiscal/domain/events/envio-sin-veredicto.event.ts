import { DomainEvent } from '@shared/domain/domain-event';

/**
 * Un sobre agotó el tope de consultas (unas 48, una por hora) y el SII
 * todavía no dice si aceptó sus documentos: queda 'sin_respuesta', deja de
 * consultarse solo y sus documentos siguen "enviado". Se emite UNA vez, al
 * pasar a 'sin_respuesta' (hallazgo F4.4 del ciclo fiscal del 01-12): antes
 * solo quedaba una línea en el log y el dueño no se enteraba. Lo que se hace
 * es volver a consultarlo (`POST /fiscal/procesos/sobres/:id/reconsultar`).
 */
export class EnvioSinVeredicto implements DomainEvent {
  readonly eventName = 'fiscal.envio-sin-veredicto';
  readonly occurredOn: Date;

  constructor(
    /** El id del sobre. */
    readonly aggregateId: string,
    /** Cuántos documentos esperan el veredicto adentro. */
    readonly cantidadDocumentos: number,
    /** 'boleta' o 'dte' (facturas y notas). */
    readonly tipoSobre: string,
    /** Cuándo salió, ISO. */
    readonly enviadoEn: string,
    /** El número de seguimiento del SII: con él se busca el envío en el sitio del SII. */
    readonly trackId: string | null,
    /**
     * Lo que contestó el SII cuando SÍ contestó, pero algo que no deja decidir
     * solo (F4.6 y F4.8 del 01-12: un envío repetido, un rechazo sin documento).
     * `null` cuando se agotó el tope de consultas sin respuesta.
     */
    readonly motivo: string | null = null,
  ) {
    this.occurredOn = new Date();
  }
}
