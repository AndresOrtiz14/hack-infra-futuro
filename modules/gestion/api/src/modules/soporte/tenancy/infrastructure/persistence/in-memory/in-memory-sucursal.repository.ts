import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { Sucursal } from '../../../domain/entities/sucursal.entity';
import { SucursalRepository } from '../../../domain/repositories/sucursal.repository';

/** Implementación en memoria de `SucursalRepository`. Mismo orden que el adapter real. */
export class InMemorySucursalRepository
  extends InMemoryRepository<Sucursal>
  implements SucursalRepository
{
  async listar(): Promise<Sucursal[]> {
    return this.ordenadas(this.todos());
  }

  async listarActivas(): Promise<Sucursal[]> {
    return this.ordenadas(this.todos().filter((s) => s.activa));
  }

  async buscarCasaMatriz(): Promise<Sucursal | null> {
    return this.todos().find((s) => s.esCasaMatriz) ?? null;
  }

  async contarActivas(): Promise<number> {
    return this.todos().filter((s) => s.activa).length;
  }

  /** El doble no separa negocios: cuenta los de siempre. */
  async contarActivasDe(): Promise<number> {
    return this.contarActivas();
  }

  /** La casa matriz primero, el resto por nombre: el orden en que el dueño piensa sus locales. */
  private ordenadas(sucursales: Sucursal[]): Sucursal[] {
    return [...sucursales].sort((a, b) => {
      if (a.esCasaMatriz !== b.esCasaMatriz) return a.esCasaMatriz ? -1 : 1;
      return a.nombre.localeCompare(b.nombre);
    });
  }
}
