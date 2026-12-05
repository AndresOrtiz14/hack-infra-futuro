import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { MovimientoCuentaRepository } from '../../domain/repositories/movimiento-cuenta.repository';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { CuentaNoEncontradaException } from '../../tesoreria.exceptions';

export interface MovimientoCuentaDTO {
  id: string;
  /** CLP con signo: positivo entra, negativo sale. */
  delta: number;
  concepto: string;
  saldoResultante: number;
  fecha: string;
  referenciaId: string | null;
  /**
   * Con qué se movió la plata: 'efectivo' | 'debito' | 'credito' |
   * 'transferencia' | 'cheque', o null si no se declaró. El front lo usa para
   * separar el arqueo: solo el efectivo está en el cajón.
   */
  medioPago: string | null;
}

/** Kardex de una cuenta, del más reciente al más antiguo (tablero de Caja). */
export class ListarMovimientosCuentaUseCase {
  constructor(
    private readonly movimientos: MovimientoCuentaRepository,
    private readonly cuentas: CuentaRepository,
  ) {}

  async execute(cuentaId: string, opciones?: { desde?: Date }): Promise<MovimientoCuentaDTO[]> {
    // Se comprueba que la cuenta EXISTA PARA QUIEN PREGUNTA antes de leer su
    // kardex: `buscarPorId` ya filtra por local, así que esto es lo que impide
    // que alguien lea el movimiento de plata de la caja del otro local pasando
    // su id a mano.
    const id = UniqueEntityId.desde(cuentaId);
    if ((await this.cuentas.buscarPorId(id)) === null) {
      throw new CuentaNoEncontradaException(cuentaId);
    }
    const movimientos = await this.movimientos.listarPorCuenta(id, opciones);
    return movimientos.map((m) => ({
      id: m.id.toString(),
      delta: m.delta.pesos,
      concepto: m.concepto,
      saldoResultante: m.saldoResultante.pesos,
      fecha: m.fecha.toISOString(),
      referenciaId: m.referenciaId,
      medioPago: m.medioPago?.codigo ?? null,
    }));
  }
}
