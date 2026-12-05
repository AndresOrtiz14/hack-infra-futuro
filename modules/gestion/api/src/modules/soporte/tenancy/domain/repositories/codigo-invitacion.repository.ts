import { CodigoInvitacion } from '../entities/codigo-invitacion.entity';

/** Puerto de persistencia de códigos de invitación (registro con llave). */
export abstract class CodigoInvitacionRepository {
  abstract guardar(codigo: CodigoInvitacion): Promise<void>;
  /** Busca por el código normalizado (mayúsculas), no por id. */
  abstract buscarPorCodigo(codigo: string): Promise<CodigoInvitacion | null>;
  /**
   * CONSUME UN USO EN FORMA ATÓMICA (auditoría 24-08, P5). El camino viejo era
   * leer, validar en memoria y guardar la copia: dos personas canjeando el
   * último uso en el mismo instante leían ambas "queda 1", entraban las dos y
   * el contador subía una sola vez — un acceso regalado y un registro que
   * miente. La implementación real es UN solo UPDATE condicional
   * (`usos = usos + 1 WHERE activo AND vigente AND usos < usos_maximos ...
   * RETURNING`): la base serializa, y el que no trae fila perdió.
   *
   * Devuelve los usos restantes tras consumir, o `null` si no había uso que
   * consumir (agotado, inactivo o vencido al momento del UPDATE). Quien llama
   * traduce ese `null` al error de negocio que corresponda.
   */
  abstract consumirUso(codigo: string, hoy: Date): Promise<{ usosRestantes: number } | null>;
}
