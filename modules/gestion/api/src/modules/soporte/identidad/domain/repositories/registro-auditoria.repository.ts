import { RegistroAuditoria } from '../entities/registro-auditoria.entity';

/** Dónde retomar el listado: la última fila de la página anterior. */
export interface PosicionEnLaBitacora {
  occurredOn: Date;
  id: string;
}

/** Filtros del listado general de la bitácora. Todos opcionales. */
export interface FiltrosDeBitacora {
  desde?: Date;
  hasta?: Date;
  usuarioId?: string;
  /**
   * Clave fina exacta ('caja.retiro') o su grupo ('caja'): sin punto se lee
   * como "todo lo que empieza con caja.", que es lo que pide el filtro por tipo.
   */
  que?: string;
  sucursalId?: string;
  /** Lo que viene DESPUÉS de esta fila, en orden del más nuevo al más viejo. */
  despuesDe?: PosicionEnLaBitacora;
  limite: number;
}

/**
 * Puerto de persistencia de la bitácora. APPEND-ONLY a propósito:
 * NO expone update ni delete — un registro de auditoría jamás se corrige
 * ni se borra (RN-12). Si algo quedó mal auditado, se agrega otro registro.
 */
export abstract class RegistroAuditoriaRepository {
  /**
   * Guarda el registro. Si ya existe uno con la misma `claveUnica` en el
   * negocio, NO hace nada y no lanza: es el mismo hecho llegando por el
   * segundo camino (camino rápido y buzón), no un error.
   */
  abstract guardar(registro: RegistroAuditoria): Promise<void>;
  /** Historial de un objeto puntual (ej. todo lo que le pasó a la venta 123), del más viejo al más nuevo. */
  abstract listarPorObjeto(entidad: string, objetoId: string): Promise<RegistroAuditoria[]>;
  /** El listado general del negocio, del más nuevo al más viejo, por páginas. */
  abstract listar(filtros: FiltrosDeBitacora): Promise<RegistroAuditoria[]>;
}
