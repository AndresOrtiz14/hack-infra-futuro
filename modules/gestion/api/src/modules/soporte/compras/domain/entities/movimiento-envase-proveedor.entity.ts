import { Entity } from '@shared/domain/entity';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { MovimientoDeEnvasesVacioException } from '../../compras.exceptions';

export interface MovimientoEnvaseProveedorProps {
  proveedorId: UniqueEntityId;
  fecha: Date;
  /** Cajones que el puesto de la feria dejó acá y hay que devolverle. */
  recibidos: number;
  /** Cajones vacíos que se le devolvieron en ese viaje. */
  devueltos: number;
  nota: string | null;
}

/**
 * LOS CAJONES QUE LE DEBO A LA FERIA.
 *
 * Es el caso INVERSO al envase retornable de la botillería: allá el negocio le
 * cobra el casco al cliente; acá el puesto de la feria le deja los cajones al
 * verdulero y se los reclama. Nadie cobra nada, pero el que pierde veinte
 * cajones los paga, y hasta acá eso vivía en la memoria del que va a la feria.
 *
 * Cada fila es un movimiento de un viaje: lo que trajo y lo que devolvió. El
 * saldo se acumula sobre TODO el historial, porque un cajón dejado en marzo
 * sigue afuera en agosto.
 */
export class MovimientoEnvaseProveedor extends Entity<MovimientoEnvaseProveedorProps> {
  private constructor(props: MovimientoEnvaseProveedorProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static registrar(props: {
    proveedorId: UniqueEntityId;
    fecha: Date;
    recibidos?: number;
    devueltos?: number;
    nota?: string | null;
  }): MovimientoEnvaseProveedor {
    const recibidos = Math.max(Math.round(props.recibidos ?? 0), 0);
    const devueltos = Math.max(Math.round(props.devueltos ?? 0), 0);
    // Un movimiento sin cajones en ninguna dirección no es un movimiento: es
    // una fila que ensucia el historial y no cambia el saldo de nadie.
    if (recibidos === 0 && devueltos === 0) {
      throw new MovimientoDeEnvasesVacioException();
    }
    return new MovimientoEnvaseProveedor({
      proveedorId: props.proveedorId,
      fecha: props.fecha,
      recibidos,
      devueltos,
      nota: props.nota?.trim() || null,
    });
  }

  static desdePersistencia(
    props: MovimientoEnvaseProveedorProps,
    id: UniqueEntityId,
  ): MovimientoEnvaseProveedor {
    return new MovimientoEnvaseProveedor(props, id);
  }

  get proveedorId(): UniqueEntityId {
    return this.props.proveedorId;
  }

  get fecha(): Date {
    return this.props.fecha;
  }

  get recibidos(): number {
    return this.props.recibidos;
  }

  get devueltos(): number {
    return this.props.devueltos;
  }

  get nota(): string | null {
    return this.props.nota;
  }
}
