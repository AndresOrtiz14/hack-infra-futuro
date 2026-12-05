import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { MovimientoEnvaseProveedor } from '../../domain/entities/movimiento-envase-proveedor.entity';
import {
  EnvasesEnPoderMio,
  MovimientoEnvaseProveedorRepository,
} from '../../domain/repositories/movimiento-envase-proveedor.repository';

/** Anota los cajones que llegaron y los vacíos que se devolvieron en ese viaje. */
export class RegistrarMovimientoDeEnvasesUseCase {
  constructor(private readonly movimientos: MovimientoEnvaseProveedorRepository) {}

  async execute(input: {
    proveedorId: string;
    fecha?: Date;
    recibidos?: number;
    devueltos?: number;
    nota?: string | null;
  }): Promise<{ id: string }> {
    const movimiento = MovimientoEnvaseProveedor.registrar({
      proveedorId: UniqueEntityId.desde(input.proveedorId),
      fecha: input.fecha ?? new Date(),
      recibidos: input.recibidos,
      devueltos: input.devueltos,
      nota: input.nota,
    });
    await this.movimientos.guardar(movimiento);
    return { id: movimiento.id.toString() };
  }
}

/** A quién le debo cajones hoy, acumulado sobre todo el historial. */
export class ListarEnvasesEnPoderMioUseCase {
  constructor(private readonly movimientos: MovimientoEnvaseProveedorRepository) {}

  async execute(): Promise<EnvasesEnPoderMio[]> {
    return this.movimientos.saldos();
  }
}
