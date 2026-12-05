import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { CuentaNoEncontradaException, RedondeoFueraDelCajonException } from '../../tesoreria.exceptions';
import { AplicarMovimientoCuentaUseCase } from './aplicar-movimiento-cuenta.use-case';

export interface AnotarRedondeoDeEfectivoInput {
  cuentaId: string;
  /** Entre -5 y 5, distinto de 0: el tope lo hace cumplir el DTO. */
  delta: number;
  concepto: string;
  /** Obligatoria: dos llamadas con la misma referencia son un solo redondeo. */
  referenciaId: string;
  /**
   * La hora de la venta, si no es ahora: la venta de la caja instalada sube
   * después y su redondeo tiene que caer en el mismo turno que ella. Por HTTP
   * no se expone.
   */
  fecha?: Date;
}

/**
 * LAS MONEDAS DEL REDONDEO, QUE LAS ANOTA EL CAJERO (ver `POST /cuentas/:id/redondeos`).
 *
 * Es el movimiento de siempre con dos candados que el movimiento libre no
 * necesita, porque este lo puede mandar alguien que no tiene Caja: la cuenta
 * tiene que ser una caja, y el medio queda fijo en efectivo. El tope de $5 va
 * en el DTO.
 */
export class AnotarRedondeoDeEfectivoUseCase {
  constructor(
    private readonly cuentas: CuentaRepository,
    private readonly aplicarMovimiento: AplicarMovimientoCuentaUseCase,
  ) {}

  async execute(input: AnotarRedondeoDeEfectivoInput): Promise<void> {
    const cuenta = await this.cuentas.buscarPorId(UniqueEntityId.desde(input.cuentaId));
    if (cuenta === null) {
      throw new CuentaNoEncontradaException(input.cuentaId);
    }
    if (!cuenta.tipo.esCaja()) {
      throw new RedondeoFueraDelCajonException(cuenta.nombre);
    }
    await this.aplicarMovimiento.execute({
      cuentaId: input.cuentaId,
      delta: input.delta,
      concepto: input.concepto,
      referenciaId: input.referenciaId,
      // Siempre efectivo: el redondeo solo existe porque no hay monedas de $1
      // ni de $5. Con otro medio el arqueo lo mandaría a "otros" y dejaría de
      // explicar el cajón, que es para lo único que sirve.
      medioPago: 'efectivo',
      fecha: input.fecha,
    });
  }
}
