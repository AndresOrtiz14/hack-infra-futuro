import { DomainEvent } from '@shared/domain/domain-event';

/**
 * Un sobre lleva más que la gracia en 'enviando': se subió (o se intentó) y el
 * SII no contestó, así que nadie sabe si sus documentos llegaron. También sale,
 * una vez, cuando el SII rechazó la subida de unos documentos varias veces
 * seguidas (`rechazosSeguidos`): no es duda, pero también hay que mirarlo. Sus folios
 * quedan RETENIDOS hasta que un administrador lo revise con el SII y lo
 * resuelva (`resolver-envio`). Se emite en cada corrida del envío mientras el
 * sobre siga en duda; quien avisa se encarga de no repetirse.
 */
export class EnvioEnDuda implements DomainEvent {
  readonly eventName = 'fiscal.envio-en-duda';
  readonly occurredOn: Date;

  constructor(
    /** El id del sobre. */
    readonly aggregateId: string,
    /** Cuántos documentos van retenidos adentro. */
    readonly cantidadDocumentos: number,
    /** 'boleta' o 'dte' (facturas y notas). */
    readonly tipoSobre: string,
    /** Cuándo salió, ISO. */
    readonly enviadoEn: string,
    /**
     * Si viene, el SII SÍ contestó, y fue que no: rechazó la subida esta
     * cantidad de veces seguidas (F4.5 del ciclo fiscal). Los documentos se
     * siguen reintentando solos, con espera.
     */
    readonly rechazosSeguidos: number | null = null,
    /** Lo que dijo el SII la última vez, o qué hacer si no se pudo firmar. */
    readonly motivo: string | null = null,
    /**
     * El documento ni siquiera salió: no se pudo firmar `rechazosSeguidos`
     * veces seguidas (F5.4 del ciclo fiscal). `aggregateId` es entonces el id
     * del primer documento, no de un sobre.
     */
    readonly noSeFirmo: boolean = false,
    /**
     * Si no se firmó, por qué ('folios-de-otro-rut' o 'certificado-o-folios'):
     * es la clave del aviso, uno por día y por causa (R1.2 del repaso fiscal).
     */
    readonly causa: string | null = null,
  ) {
    this.occurredOn = new Date();
  }
}
