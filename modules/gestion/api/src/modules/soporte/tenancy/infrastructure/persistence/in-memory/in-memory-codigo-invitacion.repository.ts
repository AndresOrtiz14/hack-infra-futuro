import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CodigoInvitacion } from '../../../domain/entities/codigo-invitacion.entity';
import { CodigoInvitacionRepository } from '../../../domain/repositories/codigo-invitacion.repository';

/** Implementación en memoria de `CodigoInvitacionRepository`. */
export class InMemoryCodigoInvitacionRepository
  extends InMemoryRepository<CodigoInvitacion>
  implements CodigoInvitacionRepository
{
  async buscarPorCodigo(codigo: string): Promise<CodigoInvitacion | null> {
    const guardado = this.todos().find((c) => c.codigo === codigo);
    if (guardado === undefined) return null;
    // Devuelve una COPIA rehidratada, igual que el adapter real (que arma el
    // agregado desde la fila). Devolver la referencia viva escondía la carrera
    // del canje en los tests: dos lectores compartían el mismo objeto y la
    // segunda validación veía la mutación de la primera, cosa que con Postgres
    // no pasa.
    return CodigoInvitacion.desdePersistencia(
      {
        codigo: guardado.codigo,
        usosMaximos: guardado.usosMaximos,
        usos: guardado.usos,
        venceEl: guardado.venceEl,
        activo: guardado.activo,
      },
      UniqueEntityId.desde(guardado.id.toString()),
    );
  }

  /**
   * Espeja el UPDATE condicional del adapter real: valida y consume sobre lo
   * ALMACENADO (la "fila"), en un solo paso sincrónico — atómico para el
   * event loop, igual que el UPDATE lo es para Postgres.
   */
  async consumirUso(codigo: string, hoy: Date): Promise<{ usosRestantes: number } | null> {
    const guardado = this.todos().find((c) => c.codigo === codigo);
    if (
      guardado === undefined ||
      !guardado.activo ||
      (guardado.venceEl !== null && hoy.getTime() > guardado.venceEl.getTime()) ||
      guardado.usos >= guardado.usosMaximos
    ) {
      return null;
    }
    const consumido = CodigoInvitacion.desdePersistencia(
      {
        codigo: guardado.codigo,
        usosMaximos: guardado.usosMaximos,
        usos: guardado.usos + 1,
        venceEl: guardado.venceEl,
        activo: guardado.activo,
      },
      UniqueEntityId.desde(guardado.id.toString()),
    );
    await this.guardar(consumido);
    return { usosRestantes: consumido.usosRestantes };
  }
}
