import { DomainEvent } from '@shared/domain/domain-event';

/**
 * Por qué los documentos no están saliendo al SII, en el aviso al dueño:
 * - `sii-no-disponible`: el SII o internet se cayeron y la caída ya dura
 *   (R1.1 del repaso fiscal). Los documentos salen solos cuando vuelva.
 * - `boletas-atrasadas`: hay boletas que pasaron la hora legal sin salir
 *   (R1.7). Algo de este lado las frena: el certificado o los folios.
 * - `documentos-atrasados`: hay facturas, notas o guías que llevan más de un
 *   día sin salir (R2.6). Lo mismo, con su propio plazo.
 */
export type ProblemaDelEnvio = 'sii-no-disponible' | 'boletas-atrasadas' | 'documentos-atrasados';

/**
 * Los documentos no están saliendo al SII y el dueño tiene que saberlo. La
 * cola lo publica en cada corrida mientras dure; quien avisa deja pasar uno
 * por día y por problema (`aggregateId` es el problema, no un sobre).
 */
export class EnvioAlSiiDetenido implements DomainEvent {
  readonly eventName = 'fiscal.envio-al-sii-detenido';
  readonly occurredOn: Date;

  constructor(
    /** El problema: es la clave del aviso. */
    readonly aggregateId: ProblemaDelEnvio,
    /** Cuántos documentos esperan, de los que vio esta corrida. */
    readonly cantidadDocumentos: number,
    /** 'boleta' o 'dte' (facturas y notas). */
    readonly tipoSobre: string,
    /** Qué lo frena, si se sabe (sin certificado vigente, el certificado no abre). */
    readonly motivo: string | null = null,
  ) {
    this.occurredOn = new Date();
  }
}
