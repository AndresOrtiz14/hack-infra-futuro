import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { AbonosDeTarjetaPort, ConciliacionDeTarjetaPort } from '../ports/abonos-de-tarjeta.port';
import { CuentaPorMedioPort } from '../ports/cuenta-por-medio.port';
import { MedioSinCuentaConfiguradaException } from '../../tesoreria.exceptions';
import { fechaLocalDesde } from '../fecha-local';
import {
  correrDias,
  DiaDeTarjeta,
  MedioDelDia,
  DIAS_HABILES_DE_ESPERA_MAX,
  DIAS_HABILES_DE_ESPERA_MIN,
  DIAS_HABILES_DE_ESPERA_POR_DEFECTO,
  tarjetaDiaPorDia,
} from './tarjeta-dia-por-dia';

/** Cuántos días mira la vista si no se le dice: un mes y un poco, para alcanzar lo atrasado del mes pasado. */
export const DIAS_HACIA_ATRAS_POR_DEFECTO = 35;
/** Lo más largo que se pide de una vez: tres meses. */
const DIAS_HACIA_ATRAS_MAX = 93;

export interface TarjetaPorDia {
  desde: string;
  hasta: string;
  /** Desde cuántos días hábiles sin depósito un día sale atrasado. */
  diasHabilesDeEspera: number;
  dias: DiaDeTarjeta[];
  /** Cuántos medios-día están atrasados. */
  atrasados: number;
  /** Cuántos medios-día llegaron incompletos (el depósito que los cubre trajo menos). */
  incompletos: number;
  /** Lo que todavía no llegó: lo vendido esperando o atrasado, más lo que les falta a los depósitos incompletos. */
  porLlegar: number;
  /** El saldo de "por cobrar" (null si no está configurada): si es 0, lo que se ve sin llegar llegó en un depósito anotado sin días. */
  pendienteDeAbono: number | null;
}

/**
 * LA TARJETA DÍA POR DÍA (conciliación sin armar períodos a mano): cada día
 * con ventas de débito o crédito, si ya llegó al banco y lo que se atrasó. Es
 * lo que el dueño mira para anotar el depósito que llegó tocando el día, en
 * vez de adivinar "desde" y "hasta".
 */
export class ConsultarTarjetaPorDiaUseCase {
  constructor(
    private readonly cuentas: CuentaRepository,
    private readonly cuentaPorMedio: CuentaPorMedioPort,
    private readonly conciliacion: ConciliacionDeTarjetaPort,
    private readonly abonos: AbonosDeTarjetaPort,
  ) {}

  async execute(input: { hoy: string; desde?: string | null; hasta?: string | null; diasHabiles?: number | null }): Promise<TarjetaPorDia> {
    const hasta = input.hasta && input.hasta <= input.hoy ? input.hasta : input.hoy;
    const masAtras = correrDias(hasta, -DIAS_HACIA_ATRAS_MAX);
    const desdePedido = input.desde ?? correrDias(hasta, -DIAS_HACIA_ATRAS_POR_DEFECTO);
    const desde = desdePedido < masAtras ? masAtras : desdePedido > hasta ? hasta : desdePedido;
    const espera = Math.min(
      DIAS_HABILES_DE_ESPERA_MAX,
      Math.max(DIAS_HABILES_DE_ESPERA_MIN, Math.trunc(input.diasHabiles ?? DIAS_HABILES_DE_ESPERA_POR_DEFECTO)),
    );

    const [ventas, depositos, pendiente] = await Promise.all([
      this.conciliacion.vendidoConTarjetaPorDia(fechaLocalDesde(desde), fechaLocalDesde(hasta)),
      this.abonos.cubrenElPeriodo(fechaLocalDesde(desde), fechaLocalDesde(hasta)),
      this.pendienteDeAbono(),
    ]);
    const dias = tarjetaDiaPorDia(ventas, depositos, input.hoy, espera);
    const medios = dias.flatMap((d) => [d.debito, d.credito]).filter((m) => m !== null);
    return {
      desde,
      hasta,
      diasHabilesDeEspera: espera,
      dias,
      atrasados: medios.filter((m) => m.estado === 'atrasado').length,
      incompletos: medios.filter((m) => m.estado === 'incompleto').length,
      porLlegar: porLlegar(medios),
      pendienteDeAbono: pendiente,
    };
  }

  private async pendienteDeAbono(): Promise<number | null> {
    try {
      const id = await this.cuentaPorMedio.resolver('debito');
      return (await this.cuentas.buscarPorId(id))?.saldo.pesos ?? null;
    } catch (e) {
      if (e instanceof MedioSinCuentaConfiguradaException) return null;
      throw e;
    }
  }
}

/**
 * Lo que falta que llegue: lo vendido que no tiene depósito, y de los depósitos
 * incompletos, lo que les falta (una vez por depósito, aunque cubra varios días).
 */
function porLlegar(medios: ReadonlyArray<MedioDelDia>): number {
  const sinDeposito = medios
    .filter((m) => m.estado === 'esperando' || m.estado === 'atrasado')
    .reduce((s, m) => s + m.vendido, 0);
  const faltantes = new Map<string, number>();
  for (const m of medios) {
    if (m.estado === 'incompleto' && m.deposito) faltantes.set(m.deposito.id, m.deposito.faltante ?? 0);
  }
  return sinDeposito + [...faltantes.values()].reduce((s, f) => s + f, 0);
}
