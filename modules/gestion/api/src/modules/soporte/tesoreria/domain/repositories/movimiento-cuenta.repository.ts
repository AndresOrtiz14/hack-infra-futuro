import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { MovimientoCuenta } from '../entities/movimiento-cuenta.entity';

/**
 * Puerto de LECTURA del kardex de `Cuenta` (trazabilidad de ingresos y
 * egresos). `Cuenta` solo persiste el saldo actual; este kardex es lo que lo
 * explica renglón por renglón.
 *
 * NO tiene `guardar` a propósito. El testigo se escribe dentro de la
 * transacción de `CuentaRepository.aplicarMovimientoAtomico`: saldo y testigo
 * se commitean juntos o no se commitea ninguno. Cuando eran dos escrituras
 * separadas, un crash en el medio dejaba el saldo movido sin fila que lo
 * explicara — y al reintentar, la guarda de abajo no encontraba nada y volvía
 * a aplicar.
 */
export abstract class MovimientoCuentaRepository {
  /**
   * Kardex de una cuenta, del más reciente al más antiguo (tablero de Caja).
   * Con `desde`, solo lo de ese instante en adelante (inclusive): la caja
   * simple pide lo del turno abierto, no el kardex de meses.
   */
  abstract listarPorCuenta(cuentaId: UniqueEntityId, opciones?: { desde?: Date }): Promise<MovimientoCuenta[]>;
  /**
   * true si ya existe un movimiento con esa `referenciaId` en el tenant.
   *
   * Es un ATAJO, no la garantía: corre FUERA de la transacción, y sirve para
   * no tomar el lock de la caja en cada reentrega del outbox. La garantía real
   * son el chequeo bajo lock y el índice único
   * `(tenant_id, referencia_id)`.
   */
  abstract existeConReferencia(referenciaId: string): Promise<boolean>;
  /** El movimiento con esa referencia en el tenant, o `null`. */
  abstract buscarPorReferencia(referenciaId: string): Promise<MovimientoCuenta | null>;
}
