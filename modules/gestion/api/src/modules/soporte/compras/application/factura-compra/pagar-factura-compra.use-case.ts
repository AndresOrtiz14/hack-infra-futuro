import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { MedioPago } from '../../domain/value-objects/medio-pago.vo';
import { FacturaCompraRepository } from '../../domain/repositories/factura-compra.repository';
import { CuentaNoDisponibleEnEsteLocalException, FacturaCompraNoEncontradaException } from '../../compras.exceptions';
import { LocalDeLaCuentaPort } from '../ports/local-de-la-cuenta.port';

export interface PagarFacturaCompraInput {
  facturaId: string;
  /** Cuenta de tesorería desde la que se paga. */
  cuentaId: string;
  /** Código de medio de pago: efectivo | transferencia | tarjeta | cheque. */
  medioPago: string;
}

/**
 * RN-10: paga una factura pendiente. Tras persistir, publica `compra.pagada`
 * para que tesoreria descuente el saldo de la cuenta (los eventos se publican
 * DESPUÉS de guardar).
 */
export class PagarFacturaCompraUseCase {
  constructor(
    private readonly facturas: FacturaCompraRepository,
    private readonly publisher: EventPublisher,
    /** Opcional para los tests de antes: sin él no se mira de qué local es la cuenta. */
    private readonly cuentas?: LocalDeLaCuentaPort,
  ) {}

  /**
   * Con la factura tomada, igual que el abono: pagar mientras entra un abono
   * no puede dejar uno de los dos afuera. La cuenta, de este local o del
   * negocio.
   */
  async execute(input: PagarFacturaCompraInput): Promise<void> {
    if (this.cuentas !== undefined && (await this.cuentas.localDe(input.cuentaId)) === null) {
      throw new CuentaNoDisponibleEnEsteLocalException();
    }
    const hecho = await this.facturas.modificarConCandado(UniqueEntityId.desde(input.facturaId), (factura) =>
      factura.pagar(UniqueEntityId.desde(input.cuentaId), MedioPago.desdeCodigo(input.medioPago)),
    );
    if (hecho === null) {
      throw new FacturaCompraNoEncontradaException(input.facturaId);
    }
    await this.publisher.publish(hecho.factura.pullDomainEvents());
  }
}
