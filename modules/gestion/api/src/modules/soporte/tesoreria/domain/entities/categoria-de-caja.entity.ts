import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { NombreCategoriaVacioException } from '../../tesoreria.exceptions';

export interface CategoriaDeCajaProps {
  nombre: string;
  /** Las que trae el sistema (Mostrador, Caja chica, Reserva): no se eliminan. */
  predefinida: boolean;
}

export interface CrearCategoriaDeCajaParams {
  nombre: string;
  predefinida?: boolean;
}

/**
 * Agregado CategoriaDeCaja: para qué se usa cada cuenta de dinero (Mostrador,
 * Caja chica, Reserva, o lo que el negocio invente). Es organización, no
 * contabilidad: no toca saldos ni movimientos, solo le pone nombre al USO —
 * el negocio con tres cajas necesita saber cuál es cuál de un vistazo.
 *
 * El sistema trae unas predefinidas y el negocio crea las suyas. La unicidad
 * del nombre dentro del tenant es una regla entre agregados: la sostiene el
 * caso de uso contra el repositorio (RN-31).
 */
export class CategoriaDeCaja extends AggregateRoot<CategoriaDeCajaProps> {
  private constructor(props: CategoriaDeCajaProps, id?: UniqueEntityId) {
    super(props, id);
  }

  /** RN-30: nombre obligatorio, sin espacios de relleno. */
  static crear(params: CrearCategoriaDeCajaParams): CategoriaDeCaja {
    const nombre = (params.nombre ?? '').trim();
    if (nombre === '') {
      throw new NombreCategoriaVacioException();
    }
    return new CategoriaDeCaja({ nombre, predefinida: params.predefinida ?? false });
  }

  /** Rehidrata desde persistencia: sin eventos ni validaciones (el estado guardado ya fue válido). */
  static desdePersistencia(props: CategoriaDeCajaProps, id: UniqueEntityId): CategoriaDeCaja {
    return new CategoriaDeCaja(props, id);
  }

  get nombre(): string {
    return this.props.nombre;
  }

  get predefinida(): boolean {
    return this.props.predefinida;
  }
}
