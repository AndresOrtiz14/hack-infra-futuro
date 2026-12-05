import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { LectorDeAvisos, Notificacion } from '../entities/notificacion.entity';

/**
 * Puerto de persistencia del agregado Notificacion. La implementación (ORM)
 * vive en infrastructure; acá solo el contrato que necesitan los casos de uso.
 */
export abstract class NotificacionRepository {
  /** Guarda el agregado tal cual (updates: marcar leída). Para CREAR, usar `crearSiNoExiste`. */
  abstract guardar(notificacion: Notificacion): Promise<void>;
  /**
   * RN-02 EN LA BASE (auditoría 24-08, P7): inserta la notificación SOLO si no
   * existe ya el mismo aviso — mismo tenant, mismo `tipo`, misma `referenciaId`
   * y mismo día — y devuelve si insertó. Antes la deduplicación era solo
   * `existeReciente` (consultar y después escribir): dos procesos que preguntan
   * a la vez leen ambos "no está" y escriben los dos, y la campanita repetida
   * es la razón por la que la gente deja de mirar los avisos. La implementación
   * real respalda esto con un índice único parcial y un
   * INSERT ... ON CONFLICT DO NOTHING: el que pierde la carrera recibe `false`
   * y NO es un error, es "ya avisado".
   *
   * Una notificación sin `referenciaId` (creada a mano) se inserta siempre.
   */
  abstract crearSiNoExiste(notificacion: Notificacion): Promise<boolean>;
  abstract buscarPorId(id: UniqueEntityId): Promise<Notificacion | null>;
  /**
   * No leídas POR ESTA PERSONA y visibles para ella (`Notificacion.esVisiblePara`):
   * las dirigidas a ella MÁS las del tenant completo (destinatarioId null,
   * RN-03), sin las de administración si no administra y sin las de otro local.
   * Ordenadas de más nueva a más vieja. Con solo el id, la mira como el
   * administrador en todos los locales.
   */
  abstract noLeidasPara(quien: UniqueEntityId | LectorDeAvisos): Promise<Notificacion[]>;
  /**
   * LAS MÁS NUEVAS, CON TOPE, Y CUÁNTAS HAY EN TOTAL (29-11-2026, #146). Las
   * mismas de `noLeidasPara`, en el mismo orden, pero solo `limite` desde la
   * `saltar`: la campana pedía todas de una vez, y un negocio con cientos de
   * avisos sin leer las bajaba enteras cada vez que la campana preguntaba.
   */
  abstract paginaDeNoLeidasPara(
    quien: LectorDeAvisos,
    pagina: { limite: number; saltar: number },
  ): Promise<{ avisos: Notificacion[]; total: number }>;
  /**
   * Marca leídas, SOLO PARA ESTA PERSONA, todas las que ve (botón "marcar
   * todas"). Desde el 19-10-2026 lo que marca el cajero no se le borra al dueño.
   */
  abstract marcarTodasLeidasPara(quien: UniqueEntityId | LectorDeAvisos): Promise<void>;
  /** Marca leída esta notificación solo para esta persona. Idempotente. */
  abstract marcarLeidaPor(notificacion: Notificacion, usuarioId: UniqueEntityId): Promise<void>;
  /**
   * Borra los avisos creados antes de `fecha` que ya leyeron TODAS las
   * personas activas que los ven, y antes de `fecha` (con sus lecturas), en
   * todos los negocios: es el aseo diario. Mientras quede alguien que lo ve y
   * no lo ha leído, se queda. Devuelve cuántos borró.
   */
  abstract caducarLeidasAntesDe(fecha: Date): Promise<number>;
  /**
   * RN-02 (idempotencia): ¿ya existe una notificación de este `tipo` para esta
   * `referenciaId` creada dentro de los últimos `ventanaMinutos`? Los handlers
   * de eventos la consultan antes de crear, para no duplicar la alerta si el
   * mismo evento de dominio se despacha más de una vez (camino rápido +
   * replay del outbox, ver `DomainEventBus`).
   *
   * Desde la auditoría 24-08 es un atajo, no la garantía: la garantía es el
   * índice único detrás de `crearSiNoExiste`. Consultar-y-después-escribir no
   * aguanta dos procesos a la vez, y por eso el guardado dejó de confiar en
   * esta lectura.
   */
  abstract existeReciente(tipo: string, referenciaId: string, ventanaMinutos: number): Promise<boolean>;

  /**
   * EL AVISO QUE SE VA SUMANDO (hallazgo H4 de la revisión del hallazgo D,
   * 03-12-2026). La única excepción a "el contenido no cambia después de
   * crearse": el aviso de las ventas sin boleta de la caja es UNO por caja y
   * por día y dice cuántas van y por cuánto, así que cada venta nueva lo
   * reescribe en vez de crear otro.
   *
   * Busca el aviso más nuevo del negocio activo con este `tipo` y esta
   * `referenciaId`, lo bloquea mientras tanto (dos ventas a la vez no se
   * pisan la cuenta), le pasa sus datos a `cambiar` y, si devuelve algo,
   * reescribe el título, el mensaje y los datos. No lo vuelve a marcar como
   * no leído. Devuelve `false` si no hay aviso que sumar.
   */
  abstract acumular?(
    tipo: string,
    referenciaId: string,
    cambiar: (datosContexto: unknown) => AvisoAcumulado | null,
  ): Promise<boolean>;
}

/** Lo que queda escrito en el aviso que se va sumando. */
export interface AvisoAcumulado {
  titulo: string;
  mensaje: string;
  datosContexto: Record<string, unknown>;
}
