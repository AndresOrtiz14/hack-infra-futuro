import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CierreCajaRepository } from '../../domain/repositories/cierre-caja.repository';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { ArqueoDeCajaPort, CobroDelTurno } from '../ports/arqueo-de-caja.port';
import { CierreCajaNoEncontradoException } from '../../tesoreria.exceptions';
import { esperadoPorMedio, esperadoPorMedioDePago, EsperadoPorMedio, EsperadoPorMedioDePago } from './lineas-de-cierre';

export interface ArqueoDTO {
  cierreId: string;
  cuentaId: string;
  /** Desde cuándo corre el arqueo (la apertura), ISO. */
  desde: string;
  /** Con cuánto abrió la caja. */
  saldoInicial: number;
  entradas: number;
  salidas: number;
  entradasEfectivo: number;
  salidasEfectivo: number;
  /** Lo que debería haber en el cajón si nadie se equivocó. */
  enCajon: number;
  /** Lo que entró por tarjeta o transferencia (no se cuenta). */
  otrosMedios: number;
  ventasDelDia: number;
  /** Con cuánto debe quedar el cajón al cerrar. Null = el negocio no lo usa. */
  fondoFijo: number | null;
  /** Desde cuánto conviene levantar plata. Null = sin aviso. */
  topeDeEfectivo: number | null;
  /** `true` cuando lo que hay en el cajón ya pasó el tope. */
  hayDemasiadoEfectivo: boolean;
  /**
   * Cuánto sobra del fondo fijo, para sugerir la levantada. 0 cuando no hay
   * fondo fijo configurado o cuando el cajón no llega a cubrirlo.
   */
  sugerenciaDeLevantada: number;
  /**
   * C2: lo esperado por medio de PAGO (efectivo, débito, crédito,
   * transferencia, cheque) con cuántos cobros lo componen, desde los cobros
   * del turno sin importar a qué cuenta fueron (C2-RN3). `otrosMedios` se
   * conserva por retrocompatibilidad pero ya no se muestra.
   */
  porMedio: EsperadoPorMedioDePago[];
  /**
   * C2: lo mismo agrupado como se cierra: débito + crédito = `tarjeta` (el
   * voucher trae un solo total). Es lo que el paso a paso pone al lado de cada
   * dato que declara el cajero, y exactamente lo que se congela al cerrar.
   */
  lineas: EsperadoPorMedio[];
  /**
   * C2: los cobros del turno que no fueron efectivo, uno por uno (hora y
   * monto), para cotejar transferencias contra comprobantes.
   */
  detalle: CobroDelTurno[];
}

/**
 * El arqueo EN VIVO de una caja abierta, calculado acá y no en el navegador.
 *
 * Antes este cálculo vivía en la pantalla: el front bajaba los movimientos,
 * filtraba por fecha y reconstruía el saldo inicial restando hacia atrás. El
 * servidor después le creía los totales al cerrar. Ahora hay UNA sola cuenta
 * del arqueo y es esta; la pantalla solo la muestra.
 */
export class ConsultarArqueoUseCase {
  constructor(
    private readonly cierres: CierreCajaRepository,
    private readonly cuentas: CuentaRepository,
    private readonly arqueo: ArqueoDeCajaPort,
  ) {}

  async execute(cierreId: string): Promise<ArqueoDTO> {
    const cierre = await this.cierres.buscarPorId(UniqueEntityId.desde(cierreId));
    if (cierre == null || !cierre.estado.esAbierto()) {
      // Un cierre cerrado ya tiene su resumen congelado: el arqueo en vivo
      // solo existe mientras la caja está abierta.
      throw new CierreCajaNoEncontradoException(cierreId);
    }
    const calculado = await this.arqueo.calcular(cierre.cuentaId.toString(), cierre.fecha, null, cierre.corteDelLocal);

    // Los cierres abiertos antes de que existiera la foto del saldo no la
    // tienen: para ellos se reconstruye desde el saldo actual de la cuenta.
    let saldoInicial = cierre.saldoAlAbrir?.pesos ?? null;
    // Se retiene para no pedir la cuenta dos veces: más abajo se le leen los
    // topes del cajón.
    let cuenta = null as Awaited<ReturnType<CuentaRepository['buscarPorId']>>;
    if (saldoInicial === null) {
      cuenta = await this.cuentas.buscarPorId(cierre.cuentaId);
      saldoInicial = (cuenta?.saldo.pesos ?? 0) - calculado.deltaTotal;
    }

    const enCajon = saldoInicial + calculado.entradasEfectivo - calculado.salidasEfectivo;
    // Los topes salen de la CUENTA, no del cierre: son configuración de la
    // caja, y cambiarlos a media tarde tiene que verse enseguida.
    const cuentaDeLaCaja = cuenta ?? (await this.cuentas.buscarPorId(cierre.cuentaId));
    const fondoFijo = cuentaDeLaCaja?.fondoFijo?.pesos ?? null;
    const topeDeEfectivo = cuentaDeLaCaja?.topeDeEfectivo?.pesos ?? null;

    return {
      cierreId: cierre.id.toString(),
      cuentaId: cierre.cuentaId.toString(),
      desde: cierre.fecha.toISOString(),
      saldoInicial,
      entradas: calculado.entradas,
      salidas: calculado.salidas,
      entradasEfectivo: calculado.entradasEfectivo,
      salidasEfectivo: calculado.salidasEfectivo,
      enCajon,
      otrosMedios: calculado.otrosMedios,
      ventasDelDia: calculado.ventasDelDia,
      fondoFijo,
      topeDeEfectivo,
      hayDemasiadoEfectivo: topeDeEfectivo !== null && enCajon > topeDeEfectivo,
      sugerenciaDeLevantada: fondoFijo !== null ? Math.max(0, enCajon - fondoFijo) : 0,
      porMedio: esperadoPorMedioDePago(calculado, saldoInicial),
      lineas: esperadoPorMedio(calculado, saldoInicial),
      detalle: calculado.detalle,
    };
  }
}
