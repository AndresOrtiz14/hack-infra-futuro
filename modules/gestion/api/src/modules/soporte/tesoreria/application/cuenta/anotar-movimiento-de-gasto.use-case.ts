import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { diaChileno, inicioDelDiaChileno } from '@shared/domain/dia-chileno';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { CierreCajaRepository } from '../../domain/repositories/cierre-caja.repository';
import { MovimientoCuentaRepository } from '../../domain/repositories/movimiento-cuenta.repository';
import { AplicarMovimientoCuentaUseCase } from './aplicar-movimiento-cuenta.use-case';

export interface AnotarMovimientoDeGastoInput {
  cuentaId: string;
  delta: number;
  concepto: string;
  medioPago?: string;
  referenciaId: string;
  /** El día del gasto ('AAAA-MM-DD'). `null` en los eventos de antes: se anota como siempre. */
  diaDelGasto?: string | null;
  /** Al anular: la referencia del movimiento que se está reponiendo (`gasto:{id}`). */
  referenciaOriginal?: string;
}

export type ResultadoMovimientoDeGasto = 'anotado' | 'ya-contado-en-el-cierre';

/**
 * LA PLATA DE UN GASTO VIEJO NO SE DESCUENTA DEL TURNO DE HOY.
 *
 * El gasto se anotaba en la caja con la hora de AHORA, aunque fuera del martes:
 * lo esperado del turno abierto de hoy bajaba por una plata que salió del
 * cajón hace días, y el cajero cerraba con un "sobrante" que no existía. Lo
 * mismo al anular un gasto viejo: la reposición entraba al turno de hoy.
 *
 * La regla, para una CAJA (en el banco no hay turnos ni arqueo y se anota como
 * siempre):
 *  - Si lo que se anota cae en un tramo que ya se contó —un turno cerrado, o
 *    antes de la apertura del turno que está abierto— NO se toca la caja: ese
 *    cajón ya se contó, y lo que faltó (o sobró) quedó en el descuadre de ese
 *    cierre. Tocarla ahora haría aparecer la misma plata como "faltó al abrir"
 *    la próxima vez. El gasto sigue en Gastos con su categoría.
 *  - Si cae dentro del turno abierto (o después del último cierre), se anota
 *    ahora, que es donde corresponde.
 *
 * El gasto de HOY se anota como siempre. La anulación mira dónde cayó el
 * movimiento original: si ese ya estaba contado, la reposición tampoco toca la
 * caja; si no llegó a anotarse, no hay nada que reponer.
 */
export class AnotarMovimientoDeGastoUseCase {
  constructor(
    private readonly aplicar: AplicarMovimientoCuentaUseCase,
    private readonly cuentas: CuentaRepository,
    private readonly cierres: CierreCajaRepository,
    private readonly movimientos: MovimientoCuentaRepository,
  ) {}

  async execute(input: AnotarMovimientoDeGastoInput, ahora: Date = new Date()): Promise<ResultadoMovimientoDeGasto> {
    const instante = await this.cuandoCuenta(input, ahora);
    if (instante !== null && (await this.yaContado(input.cuentaId, instante))) {
      return 'ya-contado-en-el-cierre';
    }
    await this.aplicar.execute({
      cuentaId: input.cuentaId,
      delta: input.delta,
      concepto: input.concepto,
      medioPago: input.medioPago,
      referenciaId: input.referenciaId,
    });
    return 'anotado';
  }

  /**
   * En qué momento cae lo que se anota, o `null` si es de hoy (se anota ahora,
   * como siempre). Al anular manda el movimiento original; si no existe, el día
   * del gasto.
   */
  private async cuandoCuenta(input: AnotarMovimientoDeGastoInput, ahora: Date): Promise<Date | null> {
    if (input.referenciaOriginal) {
      const original = await this.movimientos.buscarPorReferencia(input.referenciaOriginal);
      if (original !== null) return original.fecha;
    }
    const dia = input.diaDelGasto;
    if (!dia || dia >= diaChileno(ahora)) return null;
    // El mediodía de ese día: cualquier hora del día sirve para saber si ese
    // día ya se contó.
    return new Date(inicioDelDiaChileno(dia).getTime() + 12 * 60 * 60 * 1000);
  }

  /** ¿Ese instante ya quedó dentro de un conteo del cajón de esta caja? */
  private async yaContado(cuentaId: string, instante: Date): Promise<boolean> {
    const id = UniqueEntityId.desde(cuentaId);
    const cuenta = await this.cuentas.buscarPorId(id);
    if (cuenta === null || !cuenta.tipo.esCaja()) return false;
    const ultimo = await this.cierres.buscarUltimoPorCuenta(id);
    if (ultimo === null) return false;
    if (instante.getTime() < ultimo.fecha.getTime()) return true;
    if (ultimo.estado.esCerrado()) {
      return instante.getTime() < (ultimo.cerradoEn ?? ultimo.fecha).getTime();
    }
    return false;
  }
}
