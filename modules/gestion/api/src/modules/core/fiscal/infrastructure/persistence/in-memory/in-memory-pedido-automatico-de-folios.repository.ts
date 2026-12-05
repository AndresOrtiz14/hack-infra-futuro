import { TenantScopedStore } from '@shared/infrastructure/tenant-scoped-store';
import {
  MINUTOS_DEL_CANDADO,
  PedidoAutomaticoDeFolios,
  PedidoAutomaticoDeFoliosProps,
} from '../../../domain/entities/pedido-automatico-de-folios.entity';
import { PedidoAutomaticoDeFoliosRepository } from '../../../domain/repositories/pedido-automatico-de-folios.repository';

interface Fila extends PedidoAutomaticoDeFoliosProps {
  pidiendoDesde: Date | null;
}

/**
 * Implementación en memoria de `PedidoAutomaticoDeFoliosRepository`, para los
 * tests.
 *
 * Guarda FILAS y no agregados, y rehidrata uno nuevo en cada lectura, igual que
 * Postgres. Si guardara la instancia, dos vueltas del proceso compartirían el
 * mismo objeto y el test del candado probaría otra cosa.
 */
export class InMemoryPedidoAutomaticoDeFoliosRepository implements PedidoAutomaticoDeFoliosRepository {
  private readonly filas = new TenantScopedStore<Fila>();

  listar(): Promise<PedidoAutomaticoDeFolios[]> {
    return Promise.resolve([...this.filas.current().values()].map((fila) => this.rehidratar(fila)));
  }

  buscar(tipoDte: number): Promise<PedidoAutomaticoDeFolios | null> {
    const fila = this.filas.current().get(String(tipoDte));
    return Promise.resolve(fila === undefined ? null : this.rehidratar(fila));
  }

  guardarConfiguracion(pedido: PedidoAutomaticoDeFolios): Promise<void> {
    const actual = this.filas.current().get(String(pedido.tipoDte));
    this.filas.current().set(String(pedido.tipoDte), {
      tipoDte: pedido.tipoDte,
      activo: pedido.activo,
      cantidad: pedido.cantidad,
      cadaDias: pedido.cadaDias,
      proximaRevision: pedido.proximaRevision,
      fallosSeguidos: pedido.fallosSeguidos,
      eleccionGuardadaEn: pedido.eleccionGuardadaEn,
      ultimoIntento: actual?.ultimoIntento ?? null,
      pidiendoDesde: actual?.pidiendoDesde ?? null,
    });
    return Promise.resolve();
  }

  /** Pregunta y toma sin un `await` entre medio: en memoria eso ya es atómico. */
  reclamar(tipoDte: number, ahora: Date): Promise<boolean> {
    const fila = this.filas.current().get(String(tipoDte));
    const vencido = new Date(ahora.getTime() - MINUTOS_DEL_CANDADO * 60 * 1000);
    if (fila === undefined || (fila.pidiendoDesde !== null && fila.pidiendoDesde > vencido)) {
      return Promise.resolve(false);
    }
    fila.pidiendoDesde = ahora;
    return Promise.resolve(true);
  }

  /** Mismo contrato que Postgres: si el dueño guardó en el medio, sus fallos y su revisión mandan. */
  registrarVuelta(pedido: PedidoAutomaticoDeFolios): Promise<void> {
    const fila = this.filas.current().get(String(pedido.tipoDte));
    if (fila !== undefined) {
      if (fila.eleccionGuardadaEn?.getTime() === pedido.eleccionGuardadaEn?.getTime()) {
        fila.proximaRevision = pedido.proximaRevision;
        fila.fallosSeguidos = pedido.fallosSeguidos;
      }
      fila.ultimoIntento = pedido.ultimoIntento;
      fila.pidiendoDesde = null;
    }
    return Promise.resolve();
  }

  soltar(tipoDte: number): Promise<void> {
    const fila = this.filas.current().get(String(tipoDte));
    if (fila !== undefined) {
      fila.pidiendoDesde = null;
    }
    return Promise.resolve();
  }

  /** Para los tests: si la fila sigue tomada. */
  estaTomado(tipoDte: number): boolean {
    return (this.filas.current().get(String(tipoDte))?.pidiendoDesde ?? null) !== null;
  }

  private rehidratar(fila: Fila): PedidoAutomaticoDeFolios {
    return PedidoAutomaticoDeFolios.desdePersistencia({
      tipoDte: fila.tipoDte,
      activo: fila.activo,
      cantidad: fila.cantidad,
      cadaDias: fila.cadaDias,
      proximaRevision: fila.proximaRevision,
      ultimoIntento: fila.ultimoIntento === null ? null : { ...fila.ultimoIntento },
      fallosSeguidos: fila.fallosSeguidos,
      eleccionGuardadaEn: fila.eleccionGuardadaEn,
    });
  }
}
