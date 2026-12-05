import { Injectable, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';

/** Forma real publicada por ventas: ver `comprobante-con-el-total-de-la-caja.event.ts`. */
interface VentaConElTotalDeLaCajaEvent extends DomainEvent {
  cobrado: number;
  delServidor: number;
}

const pesos = (n: number): string => `$${n.toLocaleString('es-CL')}`;

/**
 * UNA VENTA DE LA CAJA INSTALADA QUEDÓ CON LO QUE ELLA COBRÓ (28-11-2026).
 *
 * La caja vendió con su copia de las promociones y, al subir, el servidor ya
 * no daba el mismo total (la promo venció, la apagaron, o había una nueva).
 * Como la boleta ya estaba en manos del cliente, la venta se aceptó con lo
 * cobrado. El aviso es para que el dueño la revise: es dinero.
 *
 * Uno por venta: la referencia es la venta, y la doble entrega del bus choca
 * contra el índice único de la campana.
 */
@Injectable()
export class OnVentaConElTotalDeLaCajaHandler implements OnModuleInit {
  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('comprobante.con-el-total-de-la-caja', (evento) =>
      this.manejar(evento as VentaConElTotalDeLaCajaEvent),
    );
  }

  async manejar(evento: VentaConElTotalDeLaCajaEvent): Promise<void> {
    await this.crear.execute({
      tenantId: TenantContext.currentTenantId(),
      tipo: 'venta_por_revisar',
      titulo: `Revisa una venta de la caja: se cobró ${pesos(evento.cobrado)} y con las promociones de hoy eran ${pesos(evento.delServidor)}`,
      mensaje:
        'La caja instalada vendió con las promociones que tenía guardadas, y al subir la venta ya no daban lo mismo: ' +
        'una promoción venció o la apagaron, o había una nueva que la caja todavía no conocía. ' +
        'Como la boleta ya estaba en manos del cliente, la venta quedó con lo que se cobró. Revísala en Ventas.',
      datosContexto: { ventaId: evento.aggregateId, cobrado: evento.cobrado, delServidor: evento.delServidor },
      referenciaId: `venta-por-revisar:${evento.aggregateId}`,
    });
  }
}
