import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EntidadAuditadaVaciaException } from '../../identidad.exceptions';
import { AccionAuditoria } from '../value-objects/accion-auditoria.vo';

/**
 * Por dónde llegó el registro. Cada acción usa UNA sola de las dos formas, para
 * no anotar dos veces lo mismo:
 * - `evento`: lo escribe el suscriptor de eventos de dominio (anular una venta,
 *   cambiar un precio, cerrar la caja). Es lo que ya pasó en el negocio.
 * - `accion`: lo escribe el interceptor HTTP por un `@Auditar` en el endpoint,
 *   para lo que no tiene evento propio (sacar plata, ajustar stock).
 */
export type OrigenAuditoria = 'evento' | 'accion';

export interface RegistroAuditoriaProps {
  /** null = acción del sistema (jobs, señales), igual que el usuario nullable en Django. */
  usuarioId: UniqueEntityId | null;
  /** El nombre de la persona copiado al escribir: la bitácora se sigue leyendo aunque la cuenta cambie o se desactive. */
  usuarioNombre: string | null;
  accion: AccionAuditoria;
  /** Qué tipo de objeto se tocó, en minúsculas (ej. 'venta', 'nota-credito', 'usuario'). */
  entidad: string;
  /** Id del objeto tocado; null para acciones sin objeto (login/logout/export). */
  objetoId: string | null;
  /** Snapshot legible de lo que pasó (detalle campo a campo, descripción, etc.). */
  detalle: string;
  occurredOn: Date;
  /**
   * Clave fina de lo que pasó ('venta.anulada', 'caja.retiro'). `accion` es la
   * categoría gruesa del catálogo cerrado; `que` es lo que la pantalla traduce a
   * palabras y por lo que filtra la bitácora. Vacío en filas viejas.
   */
  que: string | null;
  /** El local donde pasó. Vacío si no pasó en ninguno en particular (un precio, un usuario). */
  sucursalId: string | null;
  /** El antes y el después, o los números que importan (monto, motivo, descuadre). */
  datos: Record<string, unknown> | null;
  origen: OrigenAuditoria | null;
  /**
   * Identidad DETERMINÍSTICA del hecho, para no anotarlo dos veces: cada
   * handler de eventos corre dos veces (camino rápido y buzón), y el segundo
   * choca contra el índice único `(tenant_id, clave_unica)` y no escribe nada.
   * Vacía para lo que no se puede repetir (una acción HTTP es una sola).
   */
  claveUnica: string | null;
}

/**
 * La entidad se guarda SIEMPRE en minúsculas ('venta', 'nota-credito'): el
 * backend sugería 'Venta' y la pantalla preguntaba por 'venta', y como la
 * consulta es por igualdad, las dos formas eran dos historiales distintos del
 * mismo objeto. Normalizar al escribir y al leer cierra eso para siempre.
 */
export function normalizarEntidad(entidad: string): string {
  return (entidad ?? '').trim().toLowerCase();
}

/**
 * Bitácora de auditoría: agregado INMUTABLE, append-only. Se crea y nunca
 * se modifica: no tiene ningún método de mutación y su repositorio no expone
 * update ni delete. No registra eventos de dominio: el registro ES la
 * consecuencia de un evento, publicar 'auditoria.registrada' sería circular.
 */
export class RegistroAuditoria extends AggregateRoot<RegistroAuditoriaProps> {
  private constructor(props: RegistroAuditoriaProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(args: {
    accion: AccionAuditoria;
    entidad: string;
    usuarioId?: UniqueEntityId | null;
    usuarioNombre?: string | null;
    objetoId?: string | null;
    detalle?: string;
    /** Inyectable para tests; por defecto el momento de creación. */
    occurredOn?: Date;
    que?: string | null;
    sucursalId?: string | null;
    datos?: Record<string, unknown> | null;
    origen?: OrigenAuditoria | null;
    claveUnica?: string | null;
  }): RegistroAuditoria {
    const entidad = normalizarEntidad(args.entidad);
    if (entidad === '') {
      throw new EntidadAuditadaVaciaException();
    }
    return new RegistroAuditoria({
      usuarioId: args.usuarioId ?? null,
      usuarioNombre: args.usuarioNombre ?? null,
      accion: args.accion,
      entidad,
      objetoId: args.objetoId ?? null,
      detalle: args.detalle ?? '',
      occurredOn: args.occurredOn ?? new Date(),
      que: args.que?.trim() || null,
      sucursalId: args.sucursalId ?? null,
      datos: args.datos ?? null,
      origen: args.origen ?? null,
      claveUnica: args.claveUnica ?? null,
    });
  }

  /** Rehidrata desde persistencia: sin validaciones (el estado guardado ya fue válido). */
  static desdePersistencia(props: RegistroAuditoriaProps, id: UniqueEntityId): RegistroAuditoria {
    return new RegistroAuditoria({ ...props }, id);
  }

  get usuarioId(): UniqueEntityId | null {
    return this.props.usuarioId;
  }

  get usuarioNombre(): string | null {
    return this.props.usuarioNombre;
  }

  get accion(): AccionAuditoria {
    return this.props.accion;
  }

  get entidad(): string {
    return this.props.entidad;
  }

  get objetoId(): string | null {
    return this.props.objetoId;
  }

  get detalle(): string {
    return this.props.detalle;
  }

  get occurredOn(): Date {
    return this.props.occurredOn;
  }

  get que(): string | null {
    return this.props.que;
  }

  get sucursalId(): string | null {
    return this.props.sucursalId;
  }

  get datos(): Record<string, unknown> | null {
    return this.props.datos;
  }

  get origen(): OrigenAuditoria | null {
    return this.props.origen;
  }

  get claveUnica(): string | null {
    return this.props.claveUnica;
  }
}
