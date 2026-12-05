import { randomUUID } from 'node:crypto';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { EventPublisher } from '@shared/application/event-publisher';
import { MedioPago } from '../../domain/value-objects/medio-pago.vo';
import { FacturaCompraRepository } from '../../domain/repositories/factura-compra.repository';
import { CuentaNoDisponibleEnEsteLocalException, FacturaCompraNoEncontradaException } from '../../compras.exceptions';
import { LocalDeLaCuentaPort } from '../ports/local-de-la-cuenta.port';

export interface AbonarFacturaCompraInput {
  facturaId: string;
  cuentaId: string;
  medioPago: string;
  monto: number;
  /**
   * La identidad de ESTE abono, generada por la pantalla al abrir el diálogo:
   * el doble toque con wifi malo no paga dos veces. Sin ella se genera una.
   */
  abonoId?: string;
}

/** Lo que queda después del abono. */
export interface ResultadoDelAbono {
  abonado: number;
  saldo: number;
  estado: string;
  /** Este mismo abono ya estaba anotado: no se pagó de nuevo. */
  yaEstaba: boolean;
}

/**
 * Paga una parte de la factura del proveedor (ver `FacturaCompra.abonar`).
 *
 * CON LA FACTURA TOMADA (re-auditoría del 19-10): dos abonos a la vez leían el
 * mismo saldo y el segundo pisaba al primero al guardar. Y LA CUENTA TIENE QUE
 * SER DE ESTE LOCAL o del negocio: abonar con la caja de otro local sacaba
 * plata de un cajón que nadie de acá está contando.
 */
export class AbonarFacturaCompraUseCase {
  constructor(
    private readonly facturas: FacturaCompraRepository,
    private readonly publisher: EventPublisher,
    /** Opcional para los tests de antes: sin él no se mira de qué local es la cuenta. */
    private readonly cuentas?: LocalDeLaCuentaPort,
  ) {}

  async execute(input: AbonarFacturaCompraInput, ahora: Date): Promise<ResultadoDelAbono> {
    if (this.cuentas !== undefined && (await this.cuentas.localDe(input.cuentaId)) === null) {
      throw new CuentaNoDisponibleEnEsteLocalException();
    }
    const abonoId = input.abonoId ?? randomUUID();
    const hecho = await this.facturas.modificarConCandado(UniqueEntityId.desde(input.facturaId), (factura) => {
      if (factura.abonos.some((a) => a.id === abonoId)) return true;
      factura.abonar({
        abonoId,
        cuentaId: UniqueEntityId.desde(input.cuentaId),
        medioPago: MedioPago.desdeCodigo(input.medioPago),
        monto: Money.desdePesos(input.monto),
        fecha: ahora,
      });
      return false;
    });
    if (hecho === null) {
      throw new FacturaCompraNoEncontradaException(input.facturaId);
    }
    const { factura, resultado: yaEstaba } = hecho;
    if (!yaEstaba) await this.publisher.publish(factura.pullDomainEvents());
    return {
      abonado: factura.abonado.pesos,
      saldo: factura.saldo.pesos,
      estado: factura.estado.codigo,
      yaEstaba,
    };
  }
}

/** Pone o corrige a mano la fecha de vencimiento de una factura. */
export class CambiarVencimientoFacturaCompraUseCase {
  constructor(private readonly facturas: FacturaCompraRepository) {}

  async execute(input: { facturaId: string; fechaVencimiento: Date | null }): Promise<void> {
    const hecho = await this.facturas.modificarConCandado(UniqueEntityId.desde(input.facturaId), (factura) =>
      factura.cambiarVencimiento(input.fechaVencimiento),
    );
    if (hecho === null) {
      throw new FacturaCompraNoEncontradaException(input.facturaId);
    }
  }
}
