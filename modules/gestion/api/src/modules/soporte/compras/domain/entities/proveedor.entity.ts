import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { DatosContacto } from '../value-objects/datos-contacto.vo';
import {
  NombreProveedorVacioException,
  ProveedorYaActivoException,
  ProveedorYaInactivoException,
} from '../../compras.exceptions';

export interface ProveedorProps {
  nombre: string;
  /** Opcional (RN-02): hay proveedores informales sin RUT cargado. */
  rut: Rut | null;
  /** Opcional: teléfono/email/notas del proveedor. */
  datosContacto: DatosContacto | null;
  activo: boolean;
}

export interface ActualizarProveedorProps {
  nombre: string;
  rut?: Rut | null;
  datosContacto?: DatosContacto | null;
}

/**
 * Proveedor al que se le compra y se le paga. Espeja Proveedor de la
 * referencia Django SIN la categoría obligatoria: acá la categoría vive en
 * el Gasto (ver spec.md, Preguntas abiertas #2). Desactivar no borra:
 * preserva el historial de compras y gastos.
 */
export class Proveedor extends AggregateRoot<ProveedorProps> {
  private constructor(props: ProveedorProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(props: {
    nombre: string;
    rut?: Rut | null;
    datosContacto?: DatosContacto | null;
  }): Proveedor {
    return new Proveedor({
      nombre: Proveedor.validarNombre(props.nombre),
      rut: props.rut ?? null,
      datosContacto: props.datosContacto ?? null,
      activo: true,
    });
  }

  static desdePersistencia(props: ProveedorProps, id: UniqueEntityId): Proveedor {
    return new Proveedor(props, id);
  }

  get nombre(): string {
    return this.props.nombre;
  }

  get rut(): Rut | null {
    return this.props.rut;
  }

  get datosContacto(): DatosContacto | null {
    return this.props.datosContacto;
  }

  get activo(): boolean {
    return this.props.activo;
  }

  /** RN-01: el nombre nunca queda vacío. Rut/contacto omitidos = se quitan. */
  actualizar(props: ActualizarProveedorProps): void {
    this.props.nombre = Proveedor.validarNombre(props.nombre);
    this.props.rut = props.rut ?? null;
    this.props.datosContacto = props.datosContacto ?? null;
  }

  /** RN-03: oculta el proveedor sin romper el historial; exige estar activo. */
  desactivar(): void {
    if (!this.props.activo) {
      throw new ProveedorYaInactivoException(this.id.toString());
    }
    this.props.activo = false;
  }

  /**
   * Lo vuelve a poner en la lista, con sus facturas y su contacto como estaban.
   *
   * Quitar no borra, y hasta ahora tampoco tenía vuelta: el proveedor quitado
   * no aparecía en la lista, crearlo de nuevo chocaba con su propio RUT y el
   * negocio se quedaba sin poder cargarle facturas nunca más.
   */
  reactivar(): void {
    if (this.props.activo) {
      throw new ProveedorYaActivoException();
    }
    this.props.activo = true;
  }

  private static validarNombre(nombre: string): string {
    const limpio = nombre.trim();
    if (limpio === '') {
      throw new NombreProveedorVacioException();
    }
    return limpio;
  }
}
