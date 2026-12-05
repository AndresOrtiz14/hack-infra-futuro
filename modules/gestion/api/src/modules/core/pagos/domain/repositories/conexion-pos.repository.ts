import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ConexionPos } from '../entities/conexion-pos.entity';
import { ProveedorPos } from '../value-objects/proveedor-pos.vo';

/** Una conexión encontrada sin sesión, con el negocio al que pertenece. */
export interface ConexionDeUnNegocio {
  negocioId: string;
  conexion: ConexionPos;
}

export abstract class ConexionPosRepository {
  /**
   * Guarda con control de versión: si otro la cambió desde que se leyó, lanza
   * `ConexionModificadaEnParaleloException` y no escribe nada. La credencial
   * se guarda cifrada con el cofre.
   */
  abstract guardar(conexion: ConexionPos): Promise<void>;

  abstract buscarPorId(id: UniqueEntityId): Promise<ConexionPos | null>;

  /** Las del negocio que no están desconectadas, de la más nueva a la más vieja. */
  abstract listarVigentes(): Promise<ConexionPos[]>;

  /** La conexión del negocio con esa cuenta del proveedor, en cualquier estado. */
  abstract buscarPorCuentaDelProveedor(proveedor: ProveedorPos, cuentaProveedorId: string): Promise<ConexionPos | null>;

  /**
   * LA EXCEPCIÓN AL AISLAMIENTO POR NEGOCIO, y por eso lleva el nombre largo.
   *
   * Un aviso de Mercado Pago llega sin sesión: lo único que trae es la cuenta
   * del vendedor. Con esto se sabe de qué negocio es, para después trabajar
   * DENTRO de ese negocio. Solo devuelve las conectadas.
   */
  abstract buscarConectadasEnTodosLosNegociosPorCuenta(
    proveedor: ProveedorPos,
    cuentaProveedorId: string,
  ): Promise<ConexionDeUnNegocio[]>;

  /**
   * También cruza negocios: las conexiones conectadas cuyo token vence antes de
   * `hasta`. Es lo que recorre el barrido que las renueva.
   */
  abstract listarPorVencerEnTodosLosNegocios(hasta: Date): Promise<ConexionDeUnNegocio[]>;
}
