import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CuentaCorrienteCliente } from '../../../domain/entities/cuenta-corriente-cliente.entity';
import {
  CuentaCorrienteClienteRepository,
  MovimientoDeDeudor,
  ResultadoConsumoDeCupo,
  ResultadoMovimientoCtaCte,
} from '../../../domain/repositories/cuenta-corriente-cliente.repository';

/** Implementación en memoria de `CuentaCorrienteClienteRepository`. */
export class InMemoryCuentaCorrienteClienteRepository
  extends InMemoryRepository<CuentaCorrienteCliente>
  implements CuentaCorrienteClienteRepository
{
  async buscarPorClienteId(clienteId: UniqueEntityId): Promise<CuentaCorrienteCliente | null> {
    return this.todos().find((c) => c.clienteId.equals(clienteId)) ?? null;
  }

  async listarConSaldo(): Promise<{ clienteId: string; saldoDeudor: number }[]> {
    return this.todos()
      .filter((c) => c.saldoDeudor.pesos !== 0)
      .sort((a, b) => b.saldoDeudor.pesos - a.saldoDeudor.pesos)
      .map((c) => ({ clienteId: c.clienteId.toString(), saldoDeudor: c.saldoDeudor.pesos }));
  }

  movimientosDeLosDeudores(): Promise<Map<string, MovimientoDeDeudor[]>> {
    const porCliente = new Map<string, MovimientoDeDeudor[]>();
    for (const c of this.todos().filter((x) => x.saldoDeudor.pesos !== 0)) {
      porCliente.set(
        c.clienteId.toString(),
        [...c.movimientos]
          .sort((a, b) => a.fecha.getTime() - b.fecha.getTime())
          .map((m) => ({
            tipo: m.tipo.codigo,
            monto: m.monto.pesos,
            fecha: m.fecha,
            referenciaId: m.referenciaId,
            origen: m.origen.codigo,
          })),
      );
    }
    return Promise.resolve(porCliente);
  }

  async buscarPorReferenciaMovimiento(referenciaId: string): Promise<CuentaCorrienteCliente | null> {
    return this.todos().find((c) => c.movimientos.some((m) => m.referenciaId === referenciaId)) ?? null;
  }

  /**
   * Mismo contrato que el adapter real, incluido el chequeo de la referencia:
   * en memoria no hay concurrencia que romper, pero la idempotencia sí se
   * prueba acá y tiene que comportarse igual.
   */
  async aplicarMovimientoAtomico(
    clienteId: UniqueEntityId,
    referenciaId: string,
    aplicar: (cuenta: CuentaCorrienteCliente) => void,
  ): Promise<ResultadoMovimientoCtaCte> {
    const cuenta = await this.buscarPorClienteId(clienteId);
    if (cuenta === null) {
      return { estado: 'cuenta-no-encontrada' };
    }
    if (cuenta.yaAplico(referenciaId)) {
      return { estado: 'ya-aplicado' };
    }
    const previos = cuenta.movimientos.length;
    aplicar(cuenta);
    // Como el adapter real: el cargo de una venta consume LA RESERVA DE ESA
    // VENTA (la referencia del movimiento es el id del comprobante), para no
    // contar la misma plata dos veces. El match por monto queda de respaldo
    // para las reservas sin comprobante, igual que en la base.
    for (const movimiento of cuenta.movimientos.slice(previos)) {
      if (movimiento.tipo.codigo !== 'cargo' || movimiento.origen.codigo !== 'venta') {
        continue;
      }
      const lista = this.reservas.get(cuenta.id.toString()) ?? [];
      const propia = lista.findIndex((r) => r.comprobanteId === movimiento.referenciaId);
      const indice =
        propia >= 0
          ? propia
          : lista.findIndex((r) => r.comprobanteId === null && r.monto === movimiento.monto.pesos);
      if (indice >= 0) {
        lista.splice(indice, 1);
      }
    }
    await this.guardar(cuenta);
    return { estado: 'aplicado', cuenta };
  }

  /**
   * Reservas por cuenta corriente, cada una con la venta que la pidió (el TTL
   * no se simula: en memoria no hay relojes que probar).
   */
  private readonly reservas = new Map<string, Array<{ monto: number; comprobanteId: string | null }>>();

  /**
   * Mismo contrato que el adapter real: comprueba deuda + reservas + monto
   * contra el tope y, si cabe, reserva. En memoria no hay carrera que cerrar
   * (eso lo prueba el e2e contra Postgres); acá se prueba la SEMÁNTICA de
   * consumir en vez de preguntar.
   */
  async consumirCupoDeFiado(
    clienteId: UniqueEntityId,
    monto: number,
    tope: number,
    comprobanteId: string | null = null,
  ): Promise<ResultadoConsumoDeCupo> {
    let cuenta = await this.buscarPorClienteId(clienteId);
    if (cuenta === null) {
      cuenta = CuentaCorrienteCliente.crear({ clienteId });
      await this.guardar(cuenta);
    }
    const lista = this.reservas.get(cuenta.id.toString()) ?? [];
    // La reserva de ESTA venta ya está: es el reintento de la misma emisión, y
    // no se reserva dos veces (igual que el adapter real).
    if (comprobanteId !== null && lista.some((r) => r.comprobanteId === comprobanteId)) {
      return { permitido: true, deuda: cuenta.saldoDeudor.pesos };
    }
    const deuda = cuenta.saldoDeudor.pesos + lista.reduce((suma, r) => suma + r.monto, 0);
    if (deuda + monto > tope) {
      return { permitido: false, deuda };
    }
    lista.push({ monto, comprobanteId });
    this.reservas.set(cuenta.id.toString(), lista);
    return { permitido: true, deuda };
  }
}
