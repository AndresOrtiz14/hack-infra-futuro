import { Injectable, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';

/** Forma real publicada por ventas: ver `venta-fiada-sin-permiso.event.ts`. */
interface VentaFiadaSinPermisoEvent extends DomainEvent {
  folio: number;
  /** En pesos. */
  total: number;
}

/**
 * LA CAJA INSTALADA FIÓ SIN EL PERMISO DE FIADO (02-12-2026): aviso al que
 * administra. No frena nada: la venta ya se hizo en la caja, a veces sin
 * internet. Quién la subió está en la bitácora. Uno por venta: la referencia
 * es la venta, así que el reintento no avisa dos veces.
 */
@Injectable()
export class OnVentaFiadaSinPermisoHandler implements OnModuleInit {
  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('venta.fiada-sin-permiso', (evento) => this.manejar(evento as VentaFiadaSinPermisoEvent));
  }

  async manejar(evento: VentaFiadaSinPermisoEvent): Promise<void> {
    const total = typeof evento.total === 'number' && Number.isFinite(evento.total) ? evento.total : 0;
    const numero = typeof evento.folio === 'number' && evento.folio > 0 ? ` N° ${evento.folio}` : '';
    await this.crear.execute({
      tenantId: TenantContext.currentTenantId(),
      tipo: 'fiado_sin_permiso',
      titulo: 'Se fió desde la caja sin el permiso de Fiado',
      mensaje:
        `La caja instalada subió la venta${numero}, fiada por $${total.toLocaleString('es-CL')}, de alguien sin el permiso de Fiado. ` +
        'Como la caja ya la había hecho, quedó registrada y la deuda está en Fiado. En la bitácora ves quién la subió. ' +
        'Si esa persona tiene que fiar, dale el permiso; si no, revisa la venta con ella.',
      datosContexto: { ventaId: evento.aggregateId, folio: evento.folio ?? null, total },
      referenciaId: `fiado-sin-permiso:${evento.aggregateId}`,
      soloAdministradores: true,
    });
  }
}
