import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { ProveedorRepository } from '../../domain/repositories/proveedor.repository';
import { ProveedorNoEncontradoException } from '../../compras.exceptions';
import { ContactoInput, asegurarRutLibre, contactoDesde } from './registrar-proveedor.use-case';

export interface ActualizarProveedorInput {
  id: string;
  nombre: string;
  /** Omitido o null = se quita (RN-01). */
  rut?: string | null;
  contacto?: ContactoInput | null;
}

export class ActualizarProveedorUseCase {
  constructor(private readonly proveedores: ProveedorRepository) {}

  async execute(input: ActualizarProveedorInput): Promise<void> {
    const proveedor = await this.proveedores.buscarPorId(UniqueEntityId.desde(input.id));
    if (proveedor == null) {
      throw new ProveedorNoEncontradoException(input.id);
    }
    const rut = input.rut ? Rut.crear(input.rut) : null;
    await asegurarRutLibre(this.proveedores, rut, proveedor.id.toString());
    proveedor.actualizar({
      nombre: input.nombre,
      rut,
      datosContacto: contactoDesde(input.contacto),
    });
    await this.proveedores.guardar(proveedor);
  }
}
