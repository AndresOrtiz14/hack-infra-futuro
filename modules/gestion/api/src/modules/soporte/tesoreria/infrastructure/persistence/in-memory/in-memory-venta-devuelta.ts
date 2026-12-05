import {
  CobroDeLaVenta,
  DevolucionDeLaVenta,
  VentaDevueltaPort,
} from '../../../application/ports/venta-devuelta.port';
import { InMemoryMovimientoCuentaRepository } from './in-memory-movimiento-cuenta.repository';

/** Un cobro declarado a mano; sin `monto`, el cobro no le imputó nada a la venta. */
type CobroDeclarado = Omit<CobroDeLaVenta, 'monto'> & { monto?: number };

/**
 * Para los specs: las ventas se declaran a mano, con su local, sus cobros en
 * orden y sus notas de crédito. Lo devuelto se lee del kardex en memoria, si
 * se lo pasan, igual que la consulta real lo lee de la tabla de movimientos.
 */
export class InMemoryVentaDevuelta implements VentaDevueltaPort {
  private readonly ventas = new Map<string, { local: string | null; cobros: CobroDeLaVenta[]; notas: string[] }>();

  constructor(private readonly kardex?: InMemoryMovimientoCuentaRepository) {}

  registrar(ventaId: string, datos: { local?: string | null; cobros?: CobroDeclarado[]; notas?: string[] }): void {
    this.ventas.set(ventaId, {
      local: datos.local ?? null,
      cobros: (datos.cobros ?? []).map((c) => ({ ...c, monto: c.monto ?? 0 })),
      notas: [...(datos.notas ?? [])],
    });
  }

  localDe(ventaId: string): Promise<string | null> {
    return Promise.resolve(this.ventas.get(ventaId)?.local ?? null);
  }

  cobrosDe(ventaId: string): Promise<CobroDeLaVenta[]> {
    return Promise.resolve([...(this.ventas.get(ventaId)?.cobros ?? [])]);
  }

  async devolucionesDe(ventaId: string): Promise<DevolucionDeLaVenta[]> {
    if (this.kardex === undefined) {
      return [];
    }
    const notas = this.ventas.get(ventaId)?.notas ?? [];
    const referencias = [...notas.map((n) => `nota-credito:${n}`), `anulacion-venta:${ventaId}`];
    const devoluciones: DevolucionDeLaVenta[] = [];
    for (const referenciaId of referencias) {
      const movimiento = await this.kardex.buscarPorReferencia(referenciaId);
      if (movimiento !== null && movimiento.delta.pesos < 0) {
        devoluciones.push({
          referenciaId,
          medio: movimiento.medioPago?.codigo ?? null,
          monto: -movimiento.delta.pesos,
        });
      }
    }
    return devoluciones;
  }

  notasDe(ventaId: string): Promise<string[]> {
    return Promise.resolve([...(this.ventas.get(ventaId)?.notas ?? [])]);
  }
}
