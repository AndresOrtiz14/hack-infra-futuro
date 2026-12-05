import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { NotificacionRepository } from '../../domain/repositories/notificacion.repository';
import { VENTANA_IDEMPOTENCIA_MINUTOS } from './ventana-idempotencia';

interface StockBajoDetectadoEvent extends DomainEvent {
  productoId: string;
  cantidad: number;
  minimo: number;
  /** Lo trae desde el 18-10; los eventos que ya estaban en el buzón no. */
  nombreProducto?: string | null;
  /** Lo trae desde el 19-10; sin él, el aviso se ve en todos los locales. */
  sucursalId?: string | null;
}

/**
 * Escucha `stock.bajo-detectado` (inventario, ver
 * `src/modules/soporte/inventario/domain/events/stock-bajo-detectado.event.ts`)
 * y materializa una notificación in-app: "Quedan pocos: Pisco Capel 35° 1 L".
 *
 * El nombre viene EN EL EVENTO (lo pone inventario al emitirlo): este módulo
 * es un sumidero pasivo y no consulta el catálogo (RN-01). Si no viene, porque
 * el evento es de antes o el producto no tiene ficha en el catálogo, dice "Un
 * producto": nunca el código, que no le dice nada a nadie.
 */
@Injectable()
export class OnStockBajoDetectadoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnStockBajoDetectadoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly crear: CrearNotificacionUseCase,
    private readonly notificaciones: NotificacionRepository,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('stock.bajo-detectado', (evento) => this.manejar(evento as StockBajoDetectadoEvent));
  }

  private async manejar(evento: StockBajoDetectadoEvent): Promise<void> {
    // Hallazgo de auditoría: `evento.aggregateId` es el id de la ficha `StockProducto`, que es
    // ESTABLE para todo el ciclo de vida del producto (no cambia entre cruces distintos). Usarlo
    // solo como `referenciaId` haría que dos cruces REALES y distintos del mismo producto dentro
    // de la ventana de 60 min (RN-02) — el dominio los re-arma a propósito cuando el stock vuelve
    // a superar el mínimo, ver `StockProducto.aplicarMovimiento` — se traten como el mismo evento
    // duplicado y el segundo se pierda en silencio. Se agrega `occurredOn` (estable ante una
    // REDELIVERY real del mismo evento — camino rápido + outbox, que reenvían el mismo objeto — y
    // distinto entre dos cruces genuinos, cada uno con su propio `new Date()` de construcción) para
    // distinguir "mismo evento entregado dos veces" de "dos eventos distintos".
    const referenciaId = `${evento.aggregateId}:${new Date(evento.occurredOn).toISOString()}`;
    const yaExiste = await this.notificaciones.existeReciente(
      'stock_bajo',
      referenciaId,
      VENTANA_IDEMPOTENCIA_MINUTOS,
    );
    if (yaExiste) {
      this.logger.debug(
        `Notificación de stock bajo ya emitida recientemente (producto ${evento.productoId}); se omite duplicado.`,
      );
      return;
    }
    await this.crear.execute({
      tenantId: TenantContext.currentTenantId(),
      tipo: 'stock_bajo',
      titulo: `Quedan pocos: ${evento.nombreProducto?.trim() || 'Un producto'}`,
      mensaje: `Quedan ${evento.cantidad}; el mínimo que pusiste es ${evento.minimo}. Lo ves en Stock, en "Para reponer".`,
      referenciaId,
      // En el local donde quedaron pocos, no en los demás.
      sucursalId: evento.sucursalId ?? null,
    });
  }
}
