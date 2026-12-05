import { MovimientoEnvaseProveedor } from '../entities/movimiento-envase-proveedor.entity';

export interface EnvasesEnPoderMio {
  proveedorId: string;
  proveedor: string;
  /** Todo lo que dejó, sobre todo el historial. */
  recibidos: number;
  devueltos: number;
  /** Lo que todavía le debo. Nunca baja de cero. */
  enPoderMio: number;
}

export abstract class MovimientoEnvaseProveedorRepository {
  abstract guardar(movimiento: MovimientoEnvaseProveedor): Promise<void>;
  /** A quién le debo cajones, del que más debo al que menos. */
  abstract saldos(): Promise<EnvasesEnPoderMio[]>;
}
