import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { Notificacion } from '../domain/entities/notificacion.entity';
import { TipoNotificacion } from '../domain/value-objects/tipo-notificacion.vo';
import { NotificacionRepository } from '../domain/repositories/notificacion.repository';

export interface CrearNotificacionInput {
  tenantId: string;
  /** Código: 'stock_bajo', 'caf_por_vencer', 'trial_por_vencer', etc. */
  tipo: string;
  titulo: string;
  mensaje?: string;
  datosContexto?: any;
  canal?: string;
  /** Destinatario; null/omitido = para todo el tenant. */
  destinatarioId?: string | null;
  /** Id del evento/agregado de origen (idempotencia RN-02); omitido = sin origen (creada a mano). */
  referenciaId?: string | null;
  /** Solo para administradores; omitido = lo que diga el tipo (fiscal y plata sí). */
  soloAdministradores?: boolean;
  /** El local del aviso; omitido = de todo el negocio. */
  sucursalId?: string | null;
}

export interface CrearNotificacionOutput {
  id: string;
  /**
   * `false` = el mismo aviso ya existía (RN-02) y no se escribió nada. No es
   * un error: es la respuesta normal cuando el mismo evento llega dos veces
   * (camino rápido + buzón, o dos procesos en una ventana de despliegue).
   */
  creada: boolean;
}

/**
 * Crea una notificación. Es el sumidero de las políticas P7/P9/P11 (stock bajo,
 * descuadre, CAF por vencer). Publica notificacion.creada para los canales de
 * entrega (el port Notificador quedará como adaptador de salida).
 *
 * La deduplicación (RN-02) la decide la BASE, no una lectura previa: el
 * guardado es un insert condicional (`crearSiNoExiste`) y el duplicado que
 * pierde la carrera simplemente no inserta, no publica y devuelve
 * `creada: false` (auditoría 24-08, P7).
 */
export class CrearNotificacionUseCase {
  constructor(
    private readonly notificaciones: NotificacionRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: CrearNotificacionInput): Promise<CrearNotificacionOutput> {
    const notificacion = Notificacion.crear({
      tenantId: UniqueEntityId.desde(input.tenantId),
      tipo: TipoNotificacion.desdeCodigo(input.tipo),
      titulo: input.titulo,
      mensaje: input.mensaje,
      datosContexto: input.datosContexto,
      canal: input.canal,
      destinatarioId: input.destinatarioId ? UniqueEntityId.desde(input.destinatarioId) : null,
      referenciaId: input.referenciaId ?? null,
      soloAdministradores: input.soloAdministradores,
      sucursalId: input.sucursalId ?? null,
    });
    const creada = await this.notificaciones.crearSiNoExiste(notificacion);
    if (!creada) {
      // Nada que entregar: el aviso ya está en la campanita del que corresponde.
      return { id: notificacion.id.toString(), creada: false };
    }
    await this.publisher.publish(notificacion.pullDomainEvents());
    return { id: notificacion.id.toString(), creada: true };
  }
}
