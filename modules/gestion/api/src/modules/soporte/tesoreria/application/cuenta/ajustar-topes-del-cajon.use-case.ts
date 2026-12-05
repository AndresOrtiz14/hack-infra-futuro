import { Money } from '@shared/domain/value-objects/money.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { CuentaNoEncontradaException } from '../../tesoreria.exceptions';

export interface AjustarTopesDelCajonInput {
  cuentaId: string;
  /** `undefined` no toca el valor; `null` lo apaga. */
  fondoFijo?: number | null;
  topeDeEfectivo?: number | null;
}

/**
 * Configura los dos topes del cajón: con cuánto queda al cerrar (fondo fijo) y
 * desde cuánto conviene levantar plata (tope de efectivo).
 *
 * No mueve un peso, así que no pide clave: son referencias para que el sistema
 * sugiera y avise. `undefined` deja el valor como estaba y `null` lo apaga —
 * la distinción importa porque la pantalla manda un campo a la vez.
 */
export class AjustarTopesDelCajonUseCase {
  constructor(private readonly cuentas: CuentaRepository) {}

  async execute(input: AjustarTopesDelCajonInput): Promise<void> {
    const cuenta = await this.cuentas.buscarPorId(UniqueEntityId.desde(input.cuentaId));
    if (cuenta == null || !cuenta.activa) {
      throw new CuentaNoEncontradaException(input.cuentaId);
    }
    cuenta.ajustarTopesDelCajon({
      fondoFijo: input.fondoFijo === undefined ? undefined : this.aMoney(input.fondoFijo),
      topeDeEfectivo: input.topeDeEfectivo === undefined ? undefined : this.aMoney(input.topeDeEfectivo),
    });
    await this.cuentas.guardar(cuenta);
  }

  private aMoney(valor: number | null): Money | null {
    return valor === null ? null : Money.desdePesos(valor);
  }
}
