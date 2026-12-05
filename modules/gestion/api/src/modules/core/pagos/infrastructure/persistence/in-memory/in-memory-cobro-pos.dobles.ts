import { MaquinaResuelta, ResolverMaquinaPort } from '../../../application/ports/resolver-maquina.port';
import { MontoDeLaVentaPort, VentaParaCobrar } from '../../../application/ports/monto-de-la-venta.port';
import { CajaDelTurnoPort } from '../../../application/ports/caja-del-turno.port';

/**
 * Dobles en memoria de los puertos del cobro (para los specs), igual que los
 * repositorios en memoria: ningún módulo los cablea.
 */

export class InMemoryResolverMaquina implements ResolverMaquinaPort {
  private readonly maquinas = new Map<string, MaquinaResuelta>();

  registrar(maquina: MaquinaResuelta): MaquinaResuelta {
    this.maquinas.set(maquina.terminalId, maquina);
    return maquina;
  }

  resolver(terminalId: string): Promise<MaquinaResuelta | null> {
    return Promise.resolve(this.maquinas.get(terminalId) ?? null);
  }
}

export class InMemoryMontoDeLaVenta implements MontoDeLaVentaPort {
  private readonly ventas = new Map<string, VentaParaCobrar>();

  poner(ventaId: string, venta: VentaParaCobrar): void {
    this.ventas.set(ventaId, venta);
  }

  de(ventaId: string): Promise<VentaParaCobrar | null> {
    const venta = this.ventas.get(ventaId);
    return Promise.resolve(venta !== undefined ? { ...venta } : null);
  }
}

export class InMemoryCajaDelTurno implements CajaDelTurnoPort {
  /** Desde cuándo está abierto el turno de `caja`; `null` = desde siempre. */
  abiertoDesde: Date | null = null;

  constructor(public caja: string | null = null) {}

  cajaAbierta(): Promise<string | null> {
    return Promise.resolve(this.caja);
  }

  turnoSigueAbierto(cajaId: string, desde: Date): Promise<boolean> {
    const abierto = this.caja === cajaId && (this.abiertoDesde === null || this.abiertoDesde.getTime() <= desde.getTime());
    return Promise.resolve(abierto);
  }
}
