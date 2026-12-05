import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CuentaCorrienteClienteRepository } from '../../domain/repositories/cuenta-corriente-cliente.repository';
import { diasEntre, sinPagarDesde } from './listar-deudores.use-case';

export interface ConsultarCuentaCorrienteInput {
  /** Se resuelve por `clienteId` o, si no se conoce, por `referenciaId` (ver el repo). */
  clienteId?: string;
  referenciaId?: string;
}

export interface MovimientoCtaCteOutput {
  tipo: string;
  monto: number;
  origen: string;
  referenciaId: string;
  fecha: Date;
}

export interface ConsultarCuentaCorrienteOutput {
  id: string;
  clienteId: string;
  saldoDeudor: number;
  movimientos: MovimientoCtaCteOutput[];
  /** Desde cuándo no paga (ver `sinPagarDesde`). `null` si no debe. */
  sinPagarDesde: string | null;
  /** Cuántos días lleva sin pagar. `null` si no debe. */
  diasSinPagar: number | null;
}

/**
 * Lectura de la cuenta corriente de un cliente, incluido su kardex. La usan
 * los event handlers que necesitan resolver datos que su evento de origen no
 * trae directo (ver `on-comprobante-anulado.handler.ts`,
 * `on-nota-credito-emitida.handler.ts`, `on-nota-debito-emitida.handler.ts`).
 */
export class ConsultarCuentaCorrienteUseCase {
  constructor(private readonly cuentas: CuentaCorrienteClienteRepository) {}

  async execute(
    input: ConsultarCuentaCorrienteInput,
    /** Para contar los días sin pagar. */
    ahora: Date = new Date(),
  ): Promise<ConsultarCuentaCorrienteOutput | null> {
    const cuenta = input.clienteId != null
      ? await this.cuentas.buscarPorClienteId(UniqueEntityId.desde(input.clienteId))
      : input.referenciaId != null
        ? await this.cuentas.buscarPorReferenciaMovimiento(input.referenciaId)
        : null;
    if (cuenta == null) {
      return null;
    }
    const movimientos = cuenta.movimientos.map((m) => ({
      tipo: m.tipo.codigo,
      monto: m.monto.pesos,
      origen: m.origen.codigo,
      referenciaId: m.referenciaId,
      fecha: m.fecha,
    }));
    // Lo mismo que la lista de deudores, en orden de fecha como en el cuaderno.
    const kardex = [...movimientos]
      .sort((a, b) => a.fecha.getTime() - b.fecha.getTime())
      .map((m) => ({ ...m, tipo: m.tipo === 'cargo' ? ('cargo' as const) : ('abono' as const) }));
    const sinPagar = sinPagarDesde(cuenta.saldoDeudor.pesos, kardex);
    return {
      id: cuenta.id.toString(),
      clienteId: cuenta.clienteId.toString(),
      saldoDeudor: cuenta.saldoDeudor.pesos,
      movimientos,
      sinPagarDesde: sinPagar?.toISOString() ?? null,
      diasSinPagar: sinPagar === null ? null : diasEntre(sinPagar, ahora),
    };
  }
}
