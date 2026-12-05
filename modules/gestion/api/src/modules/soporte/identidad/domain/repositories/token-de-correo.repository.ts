import { TokenDeCorreo } from '../entities/token-de-correo.entity';

/**
 * Puerto de persistencia de los tokens que viajan por correo.
 *
 * `buscarPorHash` NO filtra por negocio, y es la única consulta del sistema que
 * cruza tenants a propósito. Tiene que ser así: el que hace click en el enlace
 * de su correo todavía no inició sesión, así que no hay negocio activo, y
 * pedirle que primero diga a qué empresa pertenece sería pedirle un dato para
 * poder devolverle el acceso que perdió. El token es de 32 bytes al azar: es él
 * quien identifica, y por eso no hace falta nada más.
 */
export abstract class TokenDeCorreoRepository {
  abstract guardar(token: TokenDeCorreo): Promise<void>;
  /** Devuelve el token y a qué negocio pertenece. `null` si no existe. */
  abstract buscarPorHash(tokenHash: string): Promise<{ token: TokenDeCorreo; tenantId: string } | null>;
  /**
   * MARCA EL TOKEN USADO SOLO SI TODAVÍA SERVÍA, en un solo paso atómico
   * (auditoría 24-08, P5). `token.usar()` sobre la copia leída no alcanza: dos
   * peticiones con el mismo enlace leen ambas la fila sin usar, las dos "la
   * marcan" en su copia y las dos siguen — el comentario de
   * `CambiarClaveConTokenUseCase` prometía un solo uso y el código no lo
   * cumplía. La implementación real es
   * `UPDATE ... SET usado_el = :ahora WHERE token_hash = :hash AND usado_el IS
   * NULL AND expira_el > :ahora`: la base serializa y devuelve si ESTA llamada
   * fue la que lo consumió. `false` = ya estaba usado, vencido, o no existe.
   */
  abstract usarSiVigente(tokenHash: string, ahora: Date): Promise<boolean>;
  /**
   * Invalida los tokens de ese uso que ese usuario tuviera dando vueltas.
   *
   * Pedir otro enlace para confirmar el correo apaga el anterior (lo pide uno
   * mismo, con sesión). Los de recuperar la clave se apagan al usar uno: pedir
   * otro ya no los apaga, porque eso lo podía hacer cualquiera (29-11-2026).
   */
  abstract invalidarLosDe(usuarioId: string, uso: string): Promise<void>;
}
