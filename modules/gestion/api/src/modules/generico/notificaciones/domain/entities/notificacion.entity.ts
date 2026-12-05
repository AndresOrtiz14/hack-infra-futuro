import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { NotificacionCreadaEvent } from '../events/notificacion-creada.event';
import { TituloVacioException } from '../../notificaciones.exceptions';
import { TipoNotificacion } from '../value-objects/tipo-notificacion.vo';

export interface NotificacionProps {
  tenantId: UniqueEntityId;
  tipo: TipoNotificacion;
  titulo: string;
  mensaje: string;
  datosContexto: any | null;
  canal: string | null;
  /** null = notificación para todo el tenant (RN-03). */
  destinatarioId: UniqueEntityId | null;
  leida: boolean;
  occurredOn: Date;
  /**
   * Id del agregado/evento de dominio que originó esta notificación (p.ej. el
   * `aggregateId` de `stock.bajo-detectado` o `caf.por_vencer`). null cuando la
   * notificación se crea a mano (vía API) sin un evento de origen. Sirve para
   * RN-02 (idempotencia): permite detectar y evitar duplicados del mismo
   * evento dentro de una ventana de tiempo corta.
   */
  referenciaId: string | null;
  /** Lo fiscal y lo de plata: no lo ve quien no administra (19-10-2026). */
  soloAdministradores: boolean;
  /** El local del aviso (caja sin cerrar, stock bajo); null = de todo el negocio. */
  sucursalId: string | null;
}

/**
 * QUIÉN MIRA LA CAMPANA: la persona, si administra, y en qué local está parada.
 * `sucursalId` null = está mirando todos los locales.
 */
export interface LectorDeAvisos {
  usuarioId: UniqueEntityId;
  esAdmin: boolean;
  sucursalId: string | null;
}

export interface CrearNotificacionParams {
  tenantId: UniqueEntityId;
  tipo: TipoNotificacion;
  titulo: string;
  mensaje?: string;
  datosContexto?: any | null;
  canal?: string | null;
  destinatarioId?: UniqueEntityId | null;
  referenciaId?: string | null;
  /** Omitido = lo que diga el tipo (`TipoNotificacion.esDeAdministracion`). */
  soloAdministradores?: boolean;
  sucursalId?: string | null;
  /** Inyectable para tests; por defecto el momento de creación. */
  occurredOn?: Date;
}

/**
 * Agregado Notificacion: aviso interno del sistema que aparece en el
 * banner/campanita/panel. En la referencia Django (`core/models.py`
 * `Notificacion` l.894-926) es global porque el sistema lo opera un único
 * admin; acá el destinatario es opcional (null = todo el tenant). Su
 * contenido es inmutable después de crearse: la única transición de estado
 * es marcarla como leída (RN-05, RN-06).
 */
export class Notificacion extends AggregateRoot<NotificacionProps> {
  private constructor(props: NotificacionProps, id?: UniqueEntityId) {
    super(props, id);
  }

  /** RN-01/RN-04: título obligatorio; nace no leída. Registra 'notificacion.creada'. */
  static crear(params: CrearNotificacionParams): Notificacion {
    const titulo = (params.titulo ?? '').trim();
    if (titulo === '') {
      throw new TituloVacioException();
    }
    const notificacion = new Notificacion({
      tenantId: params.tenantId,
      tipo: params.tipo,
      titulo,
      mensaje: (params.mensaje ?? '').trim(),
      datosContexto: params.datosContexto ?? null,
      canal: params.canal ?? null,
      destinatarioId: params.destinatarioId ?? null,
      leida: false,
      occurredOn: params.occurredOn ?? new Date(),
      referenciaId: params.referenciaId ?? null,
      soloAdministradores: params.soloAdministradores ?? params.tipo.esDeAdministracion,
      sucursalId: params.sucursalId ?? null,
    });
    notificacion.record(
      new NotificacionCreadaEvent(
        notificacion.id.toString(),
        params.tipo.codigo,
        titulo,
        notificacion.props.destinatarioId?.toString() ?? null,
      ),
    );
    return notificacion;
  }

  /** Rehidrata desde persistencia: sin eventos ni validaciones (el estado guardado ya fue válido). */
  static desdePersistencia(props: NotificacionProps, id: UniqueEntityId): Notificacion {
    return new Notificacion({ ...props }, id);
  }

  /**
   * RN-05: marca la notificación como leída PARA TODOS. Desde el 19-10-2026 la
   * campana ya no la usa (cada persona marca la suya, ver
   * `NotificacionRepository.marcarLeidaPor`); queda para lo que ya estaba
   * leído antes de eso. IDEMPOTENTE (no registra eventos).
   */
  marcarLeida(): void {
    this.props.leida = true;
  }

  get tipo(): TipoNotificacion {
    return this.props.tipo;
  }

  get titulo(): string {
    return this.props.titulo;
  }

  get mensaje(): string {
    return this.props.mensaje;
  }

  get destinatarioId(): UniqueEntityId | null {
    return this.props.destinatarioId;
  }

  /** RN-03: sin destinatario puntual = la ve todo el tenant. */
  get esParaTodoElTenant(): boolean {
    return this.props.destinatarioId === null;
  }

  /**
   * La ve quien mira si va dirigida a él o a todo el tenant (RN-03), si no es
   * de administración o quien mira administra, y si es de todo el negocio, de
   * su local, o está mirando todos los locales.
   *
   * Con solo el id (sin saber si administra ni dónde está) se mira como el
   * administrador en todos los locales: es lo que usan los handlers y sus
   * pruebas para mirar la bandeja de alguien.
   */
  esVisiblePara(quien: UniqueEntityId | LectorDeAvisos): boolean {
    const lector: LectorDeAvisos =
      quien instanceof UniqueEntityId ? { usuarioId: quien, esAdmin: true, sucursalId: null } : quien;
    if (this.props.destinatarioId !== null && !this.props.destinatarioId.equals(lector.usuarioId)) return false;
    if (this.props.soloAdministradores && !lector.esAdmin) return false;
    if (this.props.sucursalId !== null && lector.sucursalId !== null && this.props.sucursalId !== lector.sucursalId) {
      return false;
    }
    return true;
  }

  get soloAdministradores(): boolean {
    return this.props.soloAdministradores;
  }

  get sucursalId(): string | null {
    return this.props.sucursalId;
  }

  get leida(): boolean {
    return this.props.leida;
  }

  get tenantId(): UniqueEntityId {
    return this.props.tenantId;
  }

  get datosContexto(): any | null {
    return this.props.datosContexto;
  }

  get canal(): string | null {
    return this.props.canal;
  }

  get occurredOn(): Date {
    return this.props.occurredOn;
  }

  get referenciaId(): string | null {
    return this.props.referenciaId;
  }
}
