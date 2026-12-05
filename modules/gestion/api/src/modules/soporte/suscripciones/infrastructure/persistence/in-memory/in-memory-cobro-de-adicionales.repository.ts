import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CobroDeAdicionales, CobroDeAdicionalesProps } from '../../../domain/entities/cobro-de-adicionales.entity';
import { CobroDeAdicionalesRepository } from '../../../domain/repositories/cobro-de-adicionales.repository';

/**
 * En memoria, para los tests. Guarda copias, como la base, y respeta su índice
 * único: un cobro por negocio y período.
 */
export class InMemoryCobroDeAdicionalesRepository extends CobroDeAdicionalesRepository {
  private readonly filas = new Map<string, CobroDeAdicionalesProps & { id: string }>();

  buscarDelPeriodo(periodoDesde: string): Promise<CobroDeAdicionales | null> {
    const negocioId = TenantContext.currentTenantId();
    const fila = [...this.filas.values()].find((f) => f.negocioId === negocioId && f.periodoDesde === periodoDesde);
    return Promise.resolve(fila === undefined ? null : rehidratar(fila));
  }

  buscarPendiente(): Promise<CobroDeAdicionales | null> {
    const negocioId = TenantContext.currentTenantId();
    const fila = [...this.filas.values()]
      .filter((f) => f.negocioId === negocioId && f.estado === 'pendiente')
      .sort((a, b) => b.periodoDesde.localeCompare(a.periodoDesde))[0];
    return Promise.resolve(fila === undefined ? null : rehidratar(fila));
  }

  guardar(cobro: CobroDeAdicionales): Promise<void> {
    const repetida = [...this.filas.values()].find(
      (f) => f.negocioId === cobro.negocioId && f.periodoDesde === cobro.periodoDesde && f.id !== cobro.id.toString(),
    );
    if (repetida !== undefined) {
      return Promise.reject(new Error(`El negocio ${cobro.negocioId} ya tiene un cobro del período ${cobro.periodoDesde}`));
    }
    this.filas.set(cobro.id.toString(), {
      id: cobro.id.toString(),
      negocioId: cobro.negocioId,
      periodoDesde: cobro.periodoDesde,
      monto: cobro.monto,
      referencia: cobro.referencia,
      estado: cobro.estado,
      intentos: cobro.intentos,
      ordenDePago: cobro.ordenDePago,
      ultimoIntentoEl: cobro.ultimoIntentoEl,
      creadoEl: cobro.creadoEl,
      actualizadoEl: cobro.actualizadoEl,
    });
    return Promise.resolve();
  }

  /** Para los tests: todas las filas. */
  todas(): CobroDeAdicionales[] {
    return [...this.filas.values()].map(rehidratar);
  }
}

function rehidratar(fila: CobroDeAdicionalesProps & { id: string }): CobroDeAdicionales {
  const { id, ...props } = fila;
  return CobroDeAdicionales.desdePersistencia({ ...props }, UniqueEntityId.desde(id));
}
