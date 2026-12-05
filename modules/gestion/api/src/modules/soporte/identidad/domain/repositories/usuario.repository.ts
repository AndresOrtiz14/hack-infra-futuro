import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Usuario } from '../entities/usuario.entity';
import { NombreUsuario } from '../value-objects/nombre-usuario.vo';

/** Un usuario y en qué negocio vive. Solo lo devuelve la búsqueda que cruza negocios. */
export interface UsuarioEnUnNegocio {
  usuarioId: string;
  tenantId: string;
  /**
   * Cuándo se le cambió la clave por última vez. Lo usa el tope de intentos al
   * entrar con el correo: lo anotado antes de un cambio de clave no cuenta.
   */
  credencialesCambiadasEl?: Date | null;
}

/** Puerto de persistencia del agregado Usuario. */
export abstract class UsuarioRepository {
  abstract guardar(usuario: Usuario): Promise<void>;
  abstract buscarPorId(id: UniqueEntityId): Promise<Usuario | null>;
  /** Para login y para el chequeo de unicidad al crear (RN-02). */
  abstract buscarPorUsername(username: NombreUsuario): Promise<Usuario | null>;
  /** Para los guards de último admin (RN-05/RN-11): application lo consulta
   *  antes de llamar a desactivar()/degradar(). */
  abstract contarAdminsActivos(): Promise<number>;
  /** Todos los usuarios del tenant (para la administración de cuentas). */
  abstract listar(): Promise<Usuario[]>;
  /**
   * Cuántas personas activas tiene el negocio. Lo usa el tope de usuarios del
   * plan: las desactivadas no cuentan, porque ya no ocupan un puesto.
   */
  abstract contarActivos(): Promise<number>;
  /**
   * Las personas activas que trabajan en ese local, como principal o como uno
   * de sus otros locales (24-10-2026): el tope del plan es por local.
   */
  abstract contarActivosEnLocal(sucursalId: string): Promise<number>;
  /**
   * EN QUÉ NEGOCIOS ESE CORREO ES UN USUARIO ACTIVO. Cruza todos los negocios,
   * y es el único método de este puerto que lo hace (RN-24).
   *
   * No es un agujero en el aislamiento: solo la puede disparar alguien que YA
   * probó, con un token firmado por Google, que ese correo es suyo. Es la
   * pregunta "¿dónde trabajo?" hecha por el propio dueño del correo, y sin ella
   * habría que pedirle el nombre de su empresa a alguien de quien ya sabemos
   * todo lo necesario para averiguarlo.
   */
  abstract buscarActivosPorEmailEnTodosLosNegocios(email: string): Promise<UsuarioEnUnNegocio[]>;
  /**
   * MARCA EL CORREO CONFIRMADO SOLO SI LA CUENTA SIGUE TENIENDO ESE CORREO, en
   * un solo paso (29-11-2026, #150). Leer, comparar y guardar dejaba una
   * ventana: si el correo cambiaba entre medio, se confirmaba el nuevo.
   * Devuelve si confirmó.
   */
  abstract confirmarCorreoSiSigueSiendo(id: UniqueEntityId, correo: string, ahora: Date): Promise<boolean>;
}
