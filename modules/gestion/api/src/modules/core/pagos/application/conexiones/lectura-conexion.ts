import { ConexionPos } from '../../domain/entities/conexion-pos.entity';
import { FormaDeConectar } from '../../domain/value-objects/proveedor-pos.vo';

/** Lo que ve el dueño de una conexión. Nunca la credencial, ni un pedazo de ella. */
export interface LecturaConexion {
  id: string;
  proveedor: string;
  estado: string;
  /** Cómo reconoce la cuenta ("tienda@correo.cl"); null en TUU. */
  cuenta: string | null;
  /** Por qué quedó vencida o con error, en palabras. */
  motivo: string | null;
  /** Si quedó conectada con el botón o pegando la credencial de la cuenta. */
  conectadaPor: FormaDeConectar;
  creadaEl: Date;
}

export function lecturaDeConexion(conexion: ConexionPos, ahora: Date): LecturaConexion {
  return {
    id: conexion.id.toString(),
    proveedor: conexion.proveedor.clave,
    estado: conexion.estadoVisible(ahora).codigo,
    cuenta: conexion.cuenta,
    motivo: conexion.motivo,
    conectadaPor: conexion.conectadaPor(),
    creadaEl: conexion.creadaEl,
  };
}
