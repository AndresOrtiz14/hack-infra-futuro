import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { DestinoPorMedio, DestinoPorMedioRepository } from '../../../domain/repositories/destino-por-medio.repository';
import { CodigoMedioPago } from '../../../domain/value-objects/medio-pago.vo';

/** La clave del alcance "negocio" (sin local), espejo del `sucursal_id IS NULL` real. */
const DEL_NEGOCIO = '';

/**
 * Para los specs. Guarda un mapa POR ALCANCE y resuelve con la misma herencia
 * que el adapter real: lo del local pisa a lo del negocio, medio por medio.
 *
 * Que el doble tenga los dos alcances no es adorno: la siembra por defecto
 * decide si pisar un destino según esté configurado ACÁ o solo heredado, y con
 * un único alcance plano esa diferencia no existía — un spec podía pasar en
 * memoria y el local nuevo quedarse sin su propia caja de efectivo en Postgres.
 */
export class InMemoryDestinoPorMedioRepository implements DestinoPorMedioRepository {
  private readonly porAlcance = new Map<string, DestinoPorMedio[]>();

  private alcance(): string {
    return SucursalContext.filtro() ?? DEL_NEGOCIO;
  }

  async listar(): Promise<DestinoPorMedio[]> {
    const mapa = new Map<CodigoMedioPago, DestinoPorMedio>();
    for (const d of this.porAlcance.get(DEL_NEGOCIO) ?? []) mapa.set(d.medio, d);
    const local = this.alcance();
    if (local !== DEL_NEGOCIO) {
      for (const d of this.porAlcance.get(local) ?? []) mapa.set(d.medio, d);
    }
    return [...mapa.values()];
  }

  async listarDelAlcance(): Promise<DestinoPorMedio[]> {
    return [...(this.porAlcance.get(this.alcance()) ?? [])];
  }

  async cuentaPara(medio: CodigoMedioPago): Promise<UniqueEntityId | null> {
    return (await this.listar()).find((d) => d.medio === medio)?.cuentaId ?? null;
  }

  async guardar(destinos: DestinoPorMedio[]): Promise<void> {
    this.porAlcance.set(this.alcance(), [...destinos]);
  }
}
