import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CuentaCorrienteCliente } from '../entities/cuenta-corriente-cliente.entity';

/**
 * Puerto de persistencia del agregado CuentaCorrienteCliente (con su kardex de
 * movimientos). La implementación guarda la cuenta y sus movimientos en la
 * misma transacción.
 */
/** Qué pasó al intentar mover la cuenta corriente. Ninguno de los tres es un error del cliente. */
export type ResultadoMovimientoCtaCte =
  | { estado: 'aplicado'; cuenta: CuentaCorrienteCliente }
  | { estado: 'ya-aplicado' }
  | { estado: 'cuenta-no-encontrada' };

/**
 * Qué pasó al intentar consumir cupo de fiado. `deuda` es lo que el cliente
 * debe HOY para efectos del tope: su saldo más lo reservado por ventas que
 * están pasando por caja en este momento.
 */
export interface ResultadoConsumoDeCupo {
  permitido: boolean;
  deuda: number;
}

/** Un renglón del kardex del fiado, lo justo para la lista de deudores. */
export interface MovimientoDeDeudor {
  tipo: 'cargo' | 'abono';
  monto: number;
  fecha: Date;
  referenciaId: string;
  origen: string;
  /** En qué local se hizo (24-10-2026); `null` en los de antes o desde "Todos los locales". */
  sucursalId?: string | null;
}

export abstract class CuentaCorrienteClienteRepository {
  /**
   * Persiste la cuenta. Solo para CREARLA (nace en cero, sin movimientos):
   * mover el saldo por acá lee sin lock — para eso está
   * `aplicarMovimientoAtomico`. La implementación solo INSERTA movimientos,
   * nunca borra: el kardex no se reescribe.
   */
  abstract guardar(cuenta: CuentaCorrienteCliente): Promise<void>;

  /**
   * Sección crítica de la cuenta corriente: lee la cuenta CON LOCK, chequea la
   * referencia ADENTRO del lock, corre `aplicar`, y escribe saldo + movimiento
   * nuevo + outbox en UNA transacción. Mismo patrón que
   * `CuentaRepository.aplicarMovimientoAtomico` y `StockRepository`.
   *
   * POR QUÉ: `guardar` persistía el kardex borrando TODAS las filas e
   * insertando la lista que traía el agregado en memoria. Con dos escrituras a
   * la vez sobre el mismo cliente (una venta a crédito y el poller del outbox,
   * por ejemplo), las dos leen el mismo kardex, cada una le agrega lo suyo, y
   * la segunda borra e inserta SIN el movimiento de la primera: esa deuda
   * desaparece de la cuenta del cliente, saldo incluido.
   *
   * CONTRATO DE `aplicar`: corre DENTRO de la sección crítica. Cálculo en
   * memoria y nada más — sin I/O. Si lanza, se revierte todo.
   *
   * REGLA DE ORDEN DE ADQUISICIÓN: toda transacción de cuenta corriente toca
   * EXACTAMENTE UNA cuenta y toma los recursos en este orden:
   *   1. fila de `tesoreria_cuentas_corrientes` (FOR UPDATE)
   *   2. filas de `tesoreria_movimientos_cta_cte`
   *   3. filas de `outbox_events`
   */
  abstract aplicarMovimientoAtomico(
    clienteId: UniqueEntityId,
    referenciaId: string,
    aplicar: (cuenta: CuentaCorrienteCliente) => void,
  ): Promise<ResultadoMovimientoCtaCte>;
  abstract buscarPorId(id: UniqueEntityId): Promise<CuentaCorrienteCliente | null>;

  /**
   * EL TOPE DE FIADO SE CONSUME, NO SE PREGUNTA.
   *
   * Comprueba `deuda + reservas vivas + monto <= tope` y, si cabe, deja una
   * RESERVA por el monto — todo bajo el candado de la fila de esta cuenta
   * corriente. Es lo que hace que dos ventas fiadas simultáneas no se pasen
   * del tope juntas: la verificación de solo-lectura de antes les mostraba a
   * las dos la misma deuda vieja y las dos decían que sí.
   *
   * La reserva se consume cuando el cargo de la venta aterriza en el kardex
   * (`aplicarMovimientoAtomico`, cargo de origen 'venta' CON LA REFERENCIA de
   * ese comprobante), para no contar la misma plata dos veces; si la venta
   * nunca llega a emitirse, expira sola y libera el cupo.
   *
   * `comprobanteId` LE DA IDENTIDAD A LA RESERVA, y no es un adorno:
   * - Sin él, el cargo consumía "la más vieja de ese monto". El cargo que
   *   llega tarde (su reserva ya venció y la purgaron) borraba entonces la
   *   reserva VIVA de OTRA venta del mismo monto —en una botillería los montos
   *   repetidos son la norma— y reabría en cadena la doble aprobación que la
   *   reserva vino a cerrar.
   * - Y el reintento de un comprobante ya emitido reserva DOS veces: la
   *   primera ya la consumió el cargo, así que la segunda queda huérfana
   *   estrangulando el cupo, o hace rebotar con "tope superado" un reintento
   *   que solo pedía el número que ya salió impreso. Con identidad, el
   *   reintento reencuentra la SUYA y la respuesta es la misma que la primera
   *   vez.
   * `null` es el camino de compatibilidad (cargas sin comprobante): se
   * comporta como antes, por monto.
   *
   * Si el cliente aún no tiene cuenta corriente, se abre acá (deuda $0):
   * mismo criterio que el cobro atómico.
   */
  abstract consumirCupoDeFiado(
    clienteId: UniqueEntityId,
    monto: number,
    tope: number,
    comprobanteId?: string | null,
  ): Promise<ResultadoConsumoDeCupo>;

  /**
   * Las cuentas con saldo distinto de cero: quién debe y quién tiene a favor.
   *
   * Es la pregunta del fiado ("¿quién me debe?") y no se podía responder: solo
   * se podía consultar cliente por cliente, sabiendo de antemano a quién
   * mirar. Sin movimientos NO se traen: para una lista de deudores no hacen
   * falta y son el grueso de los datos.
   */
  abstract listarConSaldo(): Promise<{ clienteId: string; saldoDeudor: number }[]>;
  /**
   * El kardex de los que tienen saldo distinto de cero, liviano (sin
   * rehidratar agregados), por cliente y del más viejo al más nuevo. Es para
   * contestar "desde cuándo debe" y "cuándo pagó la última vez" en la lista de
   * deudores, que con solo el saldo no se podía.
   */
  abstract movimientosDeLosDeudores(): Promise<Map<string, MovimientoDeDeudor[]>>;
  /** Una cuenta corriente por cliente (UNIQUE(tenant_id, cliente_id) en persistencia). */
  abstract buscarPorClienteId(clienteId: UniqueEntityId): Promise<CuentaCorrienteCliente | null>;
  /**
   * Encuentra la cuenta corriente que tiene un movimiento con esa
   * `referenciaId` en su kardex. Necesario para eventos que no viajan con el
   * `clienteId` directo (ej. `nota-credito.emitida`/`nota-debito.emitida`
   * solo traen `comprobanteId`): se resuelve el cliente dueño a partir del
   * cargo que dejó el `comprobante.emitido` original.
   */
  abstract buscarPorReferenciaMovimiento(referenciaId: string): Promise<CuentaCorrienteCliente | null>;
}
