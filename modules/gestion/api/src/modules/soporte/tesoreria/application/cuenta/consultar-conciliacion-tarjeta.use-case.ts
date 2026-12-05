import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { AbonoDeTarjeta, AbonosDeTarjetaPort, ConciliacionDeTarjetaPort } from '../ports/abonos-de-tarjeta.port';
import { CuentaPorMedioPort } from '../ports/cuenta-por-medio.port';
import { MedioSinCuentaConfiguradaException } from '../../tesoreria.exceptions';
import { aFechaLocal } from '../fecha-local';

export interface ConciliacionDeTarjeta {
  desde: string;
  hasta: string;
  vendido: { debito: number; credito: number; total: number };
  /** Suma de los abonos registrados en el período. */
  abonado: number;
  /** Suma de los gastos de "Comisiones de tarjeta" en el período. */
  comision: number;
  /** comisión / vendido, en porcentaje con un decimal. 0 si no se vendió. */
  comisionEfectiva: number;
  /** Saldo actual de "Transbank por cobrar" (null si no está configurada). */
  pendienteDeAbono: number | null;
  cuentaPorCobrar: { id: string; nombre: string } | null;
  abonos: Array<AbonoDeTarjeta & { sinComisionDeclarada: boolean }>;
}

/**
 * EL MES CIERRA CONTRA EL BANCO (C4-RF3): lo vendido con tarjeta, lo que el
 * banco abonó, la comisión que se llevó Transbank y lo que todavía está por
 * cobrar. Es lo que el dueño mira a fin de mes, y lo que le da al contador la
 * comisión como número con nombre.
 */
export class ConsultarConciliacionTarjetaUseCase {
  constructor(
    private readonly cuentas: CuentaRepository,
    private readonly cuentaPorMedio: CuentaPorMedioPort,
    private readonly conciliacion: ConciliacionDeTarjetaPort,
    private readonly abonos: AbonosDeTarjetaPort,
  ) {}

  async execute(desde: Date, hasta: Date): Promise<ConciliacionDeTarjeta> {
    const [vendido, comision, listado, porCobrar] = await Promise.all([
      this.conciliacion.vendidoConTarjeta(desde, hasta),
      this.conciliacion.comisionesRegistradas(desde, hasta),
      this.abonos.listar(desde, hasta),
      this.cuentaPorCobrar(),
    ]);
    const registrados = listado.filter((a) => a.estado === 'registrado');
    const total = vendido.debito + vendido.credito;
    return {
      desde: aFechaLocal(desde),
      hasta: aFechaLocal(hasta),
      vendido: { ...vendido, total },
      abonado: registrados.reduce((s, a) => s + a.montoAbonado, 0),
      comision,
      comisionEfectiva: total > 0 ? Math.round((comision / total) * 1000) / 10 : 0,
      pendienteDeAbono: porCobrar?.saldo ?? null,
      cuentaPorCobrar: porCobrar ? { id: porCobrar.id, nombre: porCobrar.nombre } : null,
      abonos: listado.map((a) => ({ ...a, sinComisionDeclarada: a.comision === null })),
    };
  }

  private async cuentaPorCobrar(): Promise<{ id: string; nombre: string; saldo: number } | null> {
    let id: UniqueEntityId;
    try {
      id = await this.cuentaPorMedio.resolver('debito');
    } catch (e) {
      if (e instanceof MedioSinCuentaConfiguradaException) return null;
      throw e;
    }
    const cuenta = await this.cuentas.buscarPorId(id);
    return cuenta ? { id: cuenta.id.toString(), nombre: cuenta.nombre, saldo: cuenta.saldo.pesos } : null;
  }
}
