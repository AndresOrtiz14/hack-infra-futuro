import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { MovimientoCuentaRepository } from '../../domain/repositories/movimiento-cuenta.repository';
import {
  anotarEnEfectivo,
  conceptoDelDescuadre,
  PREFIJO_REFERENCIA_ANULA_DESCUADRE,
  PREFIJO_REFERENCIA_ANULA_RETIRO_AL_CERRAR,
  referenciaDelDescuadre,
  referenciaDelRetiroAlCerrar,
} from './descuadre-al-cerrar';
import { CierreCajaRepository } from '../../domain/repositories/cierre-caja.repository';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { ConfirmacionDeIdentidadPort } from '../ports/confirmacion-de-identidad.port';
import {
  ClaveIncorrectaException,
  CierreCajaNoEncontradoException,
  CajaYaAbiertaException,
  CierreModificadoException,
  CierreNoReabribleException,
  CierreNoEsElUltimoException,
} from '../../tesoreria.exceptions';
import { diaChileno } from '@shared/domain/dia-chileno';

export interface ReabrirCierreInput {
  cierreId: string;
  /** La clave de un ADMIN, tipeada de nuevo. Lo que autoriza es la clave, no la sesión. */
  clave: string;
  /** Por qué se reabre. Obligatorio (C5-RN1). */
  motivo: string;
}

export interface ReabrirCierreOutput {
  /** El cierre nuevo, abierto, del mismo turno. */
  nuevoCierreId: string;
  /** El original, ahora reemplazado. */
  reemplazadoId: string;
}

/**
 * REABRIR UN CIERRE (C5-RF5): con la clave de un supervisor y un motivo. El
 * original NO se edita ni se borra: queda `reemplazado`, con quién lo
 * reemplaza y por qué, y nace un cierre nuevo abierto para la misma cuenta,
 * con el mismo `saldoAlAbrir` y la misma fecha de apertura. El cajero pasa
 * de nuevo por el paso a paso y el turno se vuelve a cerrar.
 *
 * Solo se reabre si la cuenta no tiene ya un turno abierto (un día cerrado y
 * el siguiente ya abierto: se reabre mañana, no hoy).
 */
export class ReabrirCierreUseCase {
  constructor(
    private readonly cierres: CierreCajaRepository,
    private readonly identidad: ConfirmacionDeIdentidadPort,
    private readonly cuentas: CuentaRepository,
    private readonly movimientos: MovimientoCuentaRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: ReabrirCierreInput): Promise<ReabrirCierreOutput> {
    // Primero si el cierre existe y recién después la clave: al revés, un id
    // inventado contestaba "clave incorrecta" con la clave mala y "no
    // encontrado" con la buena, y eso servía para saber cuándo se acertó.
    const cierre = await this.cierres.buscarPorId(UniqueEntityId.desde(input.cierreId));
    if (cierre == null) {
      throw new CierreCajaNoEncontradoException(input.cierreId);
    }
    if (!(await this.identidad.confirmar(input.clave))) {
      throw new ClaveIncorrectaException();
    }
    // Primero lo que dice el propio cierre (un reemplazado no se reabre, C5-RN2;
    // un abierto tampoco), y recién después si la cuenta ya tiene turno abierto.
    if (!cierre.estado.esCerrado()) {
      throw new CierreNoReabribleException(cierre.id.toString(), cierre.estado.codigo);
    }
    const abierto = await this.cierres.buscarAbiertoPorCuenta(cierre.cuentaId);
    if (abierto != null) {
      const cuenta = await this.cuentas.buscarPorId(cierre.cuentaId);
      throw new CajaYaAbiertaException(
        abierto.id.toString(),
        cuenta?.nombre ?? 'esa caja',
        abierto.fecha,
      );
    }
    // SOLO EL ÚLTIMO CIERRE DE ESTA CAJA: el turno reabierto vuelve a contar el
    // kardex de esta caja desde su apertura hasta ahora, y con un cierre
    // posterior de la misma caja sumaría dos veces lo de los días que vinieron
    // después. El cierre posterior de OTRA caja del local no cuenta esta caja,
    // así que no lo impide (antes se miraba el local entero y bloqueaba la
    // reapertura de una caja porque se había cerrado otra).
    const ultimo = await this.cierres.buscarUltimoCerradoPorCuenta(cierre.cuentaId);
    if (ultimo !== null && !ultimo.id.equals(cierre.id)) {
      throw new CierreNoEsElUltimoException(diaChileno(ultimo.fecha));
    }
    const nuevo = cierre.reabrir(input.motivo); // lanza si no hay motivo
    // LA REAPERTURA ENTERA ES UNA TRANSACCIÓN (P4). Antes eran dos `guardar`
    // sueltos: un proceso caído en el medio dejaba el turno nuevo abierto con
    // el original todavía 'cerrado' (el turno fantasma que bloquea el local),
    // y dos reaperturas simultáneas pasaban las dos la validación de arriba —
    // que corre sobre una lectura sin lock — y creaban DOS turnos abiertos.
    // Ahora el repositorio marca el original condicionado a su versión y crea
    // el nuevo en la misma transacción; el segundo en llegar pierde ahí, y se
    // le traduce al error que ya conoce la pantalla.
    try {
      await this.cierres.reabrir(cierre, nuevo);
    } catch (error) {
      if (error instanceof CierreModificadoException) {
        const fresco = await this.cierres.buscarPorId(cierre.id);
        if (fresco !== null && !fresco.estado.esCerrado()) {
          throw new CierreNoReabribleException(fresco.id.toString(), fresco.estado.codigo);
        }
      }
      throw error;
    }
    await this.deshacerElDescuadreAsentado(cierre.id.toString(), cierre.cuentaId, cierre.resumen?.descuadre().pesos ?? 0);
    await this.deshacerElRetiroAlCerrar(cierre.id.toString(), cierre.cuentaId);
    return { nuevoCierreId: nuevo.id.toString(), reemplazadoId: cierre.id.toString() };
  }

  /**
   * El turno reabierto se vuelve a contar desde su apertura, y en ese tramo cae
   * el movimiento con que el cierre dejó la caja en lo contado. Si no se
   * deshace, el arqueo del turno reabierto ya traería el faltante "pagado" y el
   * nuevo cierre saldría cuadrado sin que nadie haya encontrado la plata. Los
   * cierres de antes del arreglo no tienen ese movimiento: no hay nada que
   * deshacer.
   */
  private async deshacerElDescuadreAsentado(cierreId: string, cuentaId: UniqueEntityId, descuadre: number): Promise<void> {
    if (descuadre === 0) return;
    if (!(await this.movimientos.existeConReferencia(referenciaDelDescuadre(cierreId)))) return;
    await anotarEnEfectivo(this.cuentas, this.publisher, {
      cuentaId,
      delta: -descuadre,
      concepto: `Se reabrió el cierre y se vuelve a contar (${conceptoDelDescuadre(descuadre).replace('Descuadre al cerrar: ', '')})`,
      referenciaId: `${PREFIJO_REFERENCIA_ANULA_DESCUADRE}${cierreId}`,
    });
  }

  /**
   * LO QUE SE LLEVÓ AL CERRAR VUELVE AL TURNO (auditoría del front del 12-11,
   * S16). El retiro cae después del cierre original, o sea dentro del tramo
   * que el turno reabierto vuelve a contar: sin deshacerlo, el que contó mal y
   * reabre para contar bien seguía con un sobrante por todo lo que se llevó.
   * Se deshace por lo que de verdad quedó anotado (el movimiento), no por lo
   * que dice el cierre: si el movimiento se perdió, no hay nada que deshacer.
   */
  private async deshacerElRetiroAlCerrar(cierreId: string, cuentaId: UniqueEntityId): Promise<void> {
    const retiro = await this.movimientos.buscarPorReferencia(referenciaDelRetiroAlCerrar(cierreId));
    if (retiro === null || !retiro.delta.esNegativo()) return;
    const monto = -retiro.delta.pesos;
    await anotarEnEfectivo(this.cuentas, this.publisher, {
      cuentaId,
      delta: monto,
      concepto: `Se reabrió el cierre y vuelve al cajón lo que se llevó ($${monto.toLocaleString('es-CL')})`,
      referenciaId: `${PREFIJO_REFERENCIA_ANULA_RETIRO_AL_CERRAR}${cierreId}`,
    });
  }
}
