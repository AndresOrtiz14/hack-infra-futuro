import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { Cuenta } from '../../domain/entities/cuenta.entity';
import { TipoCuenta } from '../../domain/value-objects/tipo-cuenta.vo';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';

export interface AsegurarCuentaPorCobrarDelLocalInput {
  /**
   * Qué cuenta es, estable aunque el dueño la renombre ('mercadopago', 'tuu').
   * Con esto y el local sale su id, así que pedirla dos veces a la vez termina
   * en la misma cuenta y no en dos.
   */
  clave: string;
  /** Cómo nace llamándose ("Mercado Pago por cobrar"). */
  nombre: string;
  negocioId: string;
  sucursalId: string;
}

export interface AsegurarCuentaPorCobrarDelLocalOutput {
  id: string;
  creada: boolean;
}

/**
 * LA CUENTA DONDE ENTRA LO QUE COBRA UNA MÁQUINA INTEGRADA (M3-RF2).
 *
 * Mercado Pago y TUU no abonan como Transbank, así que lo que cobran no puede ir
 * a "Transbank por cobrar": cada proveedor tiene su cuenta, y es del LOCAL,
 * porque con dos locales la tarjeta de uno no puede aparecer en el turno del
 * otro. Corre dentro del local (el que llama abre su contexto).
 *
 * Si ya existe, se devuelve aunque el dueño la haya renombrado; si la había
 * apagado, se vuelve a prender, porque una máquina conectada tiene que tener
 * dónde dejar la plata. Nunca se crea una segunda.
 */
export class AsegurarCuentaPorCobrarDelLocalUseCase {
  constructor(
    private readonly cuentas: CuentaRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: AsegurarCuentaPorCobrarDelLocalInput): Promise<AsegurarCuentaPorCobrarDelLocalOutput> {
    const id = UniqueEntityId.derivado(`cuenta-por-cobrar:${input.negocioId}:${input.sucursalId}:${input.clave}`);

    const existente = await this.cuentas.buscarPorId(id);
    if (existente !== null) {
      if (!existente.activa) {
        existente.activar();
        await this.cuentas.guardar(existente);
      }
      return { id: id.toString(), creada: false };
    }

    const cuenta = Cuenta.crear({ id, nombre: input.nombre, tipo: TipoCuenta.BILLETERA_DIGITAL, delLocal: true });
    await this.cuentas.guardar(cuenta);
    await this.publisher.publish(cuenta.pullDomainEvents());
    return { id: id.toString(), creada: true };
  }
}
