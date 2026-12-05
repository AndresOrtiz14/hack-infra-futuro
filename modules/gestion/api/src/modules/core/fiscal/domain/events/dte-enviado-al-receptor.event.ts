import { DomainEvent } from '@shared/domain/domain-event';

/**
 * LA FACTURA (O LA NOTA) SALIÓ POR CORREO AL CLIENTE, con su XML y su PDF.
 * Lo anota la bitácora en la ficha de la venta.
 */
export class DteEnviadoAlReceptor implements DomainEvent {
  readonly eventName = 'dte.enviado-al-receptor';
  readonly occurredOn: Date;

  constructor(
    readonly aggregateId: string,
    /** Id del documento comercial de origen (venta, NC, ND). */
    readonly documentoOrigenId: string,
    readonly tipoDte: number,
    readonly folio: number,
    readonly correo: string,
    /** `true` si alguien lo mandó desde la venta; `false` si salió solo al aceptarlo el SII. */
    readonly manual: boolean,
    ahora: Date,
  ) {
    this.occurredOn = ahora;
  }
}
