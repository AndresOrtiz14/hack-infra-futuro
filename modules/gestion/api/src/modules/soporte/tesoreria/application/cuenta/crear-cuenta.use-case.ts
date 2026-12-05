import { Money } from '@shared/domain/value-objects/money.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { Cuenta } from '../../domain/entities/cuenta.entity';
import { MovimientoCuenta } from '../../domain/entities/movimiento-cuenta.entity';
import { TipoCuenta } from '../../domain/value-objects/tipo-cuenta.vo';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';

export interface CrearCuentaInput {
  nombre: string;
  /** Código de tipo: 'caja', 'banco', 'billetera_digital'. */
  tipo: string;
  saldoInicial?: number;
  /** La categoría de uso, si ya se sabe al crearla. */
  categoriaId?: string | null;
}

export interface CrearCuentaOutput {
  id: string;
}

export class CrearCuentaUseCase {
  constructor(
    private readonly cuentas: CuentaRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: CrearCuentaInput): Promise<CrearCuentaOutput> {
    // La cuenta nace SIEMPRE en $0 y la plata entra por el mismo camino que
    // cualquier otro peso: con su fila de kardex. Antes el saldo inicial se
    // seteaba al construir el agregado y no dejaba testigo, así que toda caja
    // abierta con plata arrancaba con un monto que ninguna línea explicaba —
    // en la base de desarrollo eso dejó un descuadre de exactamente $50.000
    // entre `saldo_actual` y la suma del kardex.
    const cuenta = Cuenta.crear({
      nombre: input.nombre,
      tipo: TipoCuenta.desdeCodigo(input.tipo),
      categoriaId: input.categoriaId ? UniqueEntityId.desde(input.categoriaId) : null,
    });
    await this.cuentas.guardar(cuenta);
    await this.publisher.publish(cuenta.pullDomainEvents());

    const saldoInicial = input.saldoInicial ?? 0;
    if (saldoInicial !== 0) {
      // Si el proceso muere entre las dos escrituras, la cuenta queda en $0 sin
      // apertura: estado CONSISTENTE (saldo == suma del kardex == 0), que se
      // puede reaplicar a mano y es idempotente por `apertura:{cuentaId}`.
      const referencia = `apertura:${cuenta.id.toString()}`;
      const resultado = await this.cuentas.aplicarMovimientoAtomico(cuenta.id, referencia, (c) => {
        const delta = Money.desdePesos(saldoInicial);
        c.aplicarMovimiento(delta, 'Saldo inicial');
        return MovimientoCuenta.crear({
          cuentaId: c.id,
          delta,
          concepto: 'Saldo inicial',
          saldoResultante: c.saldo,
          referenciaId: referencia,
          medioPago: null,
        });
      });
      if (resultado.estado === 'aplicado') {
        await this.publisher.publish(resultado.cuenta.pullDomainEvents());
      }
    }

    return { id: cuenta.id.toString() };
  }
}
