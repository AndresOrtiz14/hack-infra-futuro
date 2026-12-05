import { UniqueEntityId } from './unique-entity-id';

/**
 * Entidad: identidad propia (id) + ciclo de vida. Dos entidades son iguales
 * si comparten id, sin importar sus atributos.
 *
 * Convención: constructor privado en las subclases, con dos fábricas:
 *  - `crear(...)`   valida invariantes y registra eventos de creación.
 *  - `desdePersistencia(props, id)` rehidrata sin eventos ni validaciones
 *    de transición (el estado guardado ya fue válido).
 */
export abstract class Entity<Props> {
  readonly id: UniqueEntityId;
  protected props: Props;

  protected constructor(props: Props, id?: UniqueEntityId) {
    this.id = id ?? UniqueEntityId.crear();
    this.props = props;
  }

  equals(otra?: Entity<unknown> | null): boolean {
    if (otra == null) {
      return false;
    }
    if (this === otra) {
      return true;
    }
    return this.id.equals(otra.id);
  }
}
