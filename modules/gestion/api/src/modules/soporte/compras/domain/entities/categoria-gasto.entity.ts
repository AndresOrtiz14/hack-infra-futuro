import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import {
  NombreCategoriaGastoVacioException,
  CategoriaGastoYaInactivaException,
  CategoriaGastoYaActivaException,
} from '../../compras.exceptions';

export interface CategoriaGastoProps {
  /** Único por tenant (RN-17): la unicidad la sostiene el repositorio. */
  nombre: string;
  activa: boolean;
}

/**
 * Categoría de gasto (Sueldos, Arriendo, Servicios…). Las crea el usuario
 * desde la UI, sin precarga (igual que la referencia Django). Desactivar
 * la esconde de los formularios sin romper los gastos históricos.
 */
export class CategoriaGasto extends AggregateRoot<CategoriaGastoProps> {
  private constructor(props: CategoriaGastoProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(props: { nombre: string }): CategoriaGasto {
    return new CategoriaGasto({
      nombre: CategoriaGasto.validarNombre(props.nombre),
      activa: true,
    });
  }

  static desdePersistencia(props: CategoriaGastoProps, id: UniqueEntityId): CategoriaGasto {
    return new CategoriaGasto(props, id);
  }

  get nombre(): string {
    return this.props.nombre;
  }

  get activa(): boolean {
    return this.props.activa;
  }

  /** RN-16: el nombre nunca queda vacío (la unicidad la valida el caso de uso). */
  renombrar(nuevoNombre: string): void {
    this.props.nombre = CategoriaGasto.validarNombre(nuevoNombre);
  }

  /** RN-18: esconde la categoría sin tocar los gastos históricos. */
  desactivar(): void {
    if (!this.props.activa) {
      throw new CategoriaGastoYaInactivaException(this.id.toString());
    }
    this.props.activa = false;
  }

  /** RN-18: vuelve a ofrecer la categoría en los formularios. */
  activar(): void {
    if (this.props.activa) {
      throw new CategoriaGastoYaActivaException(this.id.toString());
    }
    this.props.activa = true;
  }

  private static validarNombre(nombre: string): string {
    const limpio = nombre.trim();
    if (limpio === '') {
      throw new NombreCategoriaGastoVacioException();
    }
    return limpio;
  }
}
