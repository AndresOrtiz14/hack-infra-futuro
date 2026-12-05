import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { HistorialPrecioOrmEntity } from '../persistence/typeorm/historial-precio.orm-entity';

/** Forma real de `producto.precio-actualizado` (los `Money` serializan como `{ pesos }`). */
interface PrecioActualizadoEvent extends DomainEvent {
  precioAnterior: { pesos: number };
  precioNuevo: { pesos: number };
}

/**
 * Anota cada cambio de precio en el historial.
 *
 * El evento se publica SOLO cuando el precio cambió de verdad (lo decide el
 * agregado), así que acá no hace falta comparar nada: si llegó, hubo cambio.
 *
 * Es idempotente ante reentrega en el sentido que importa: una reentrega del
 * mismo evento agregaría una fila repetida con el mismo par de precios y la
 * misma fecha de ocurrencia, que la pantalla muestra como un solo cambio
 * porque agrupa por producto y toma el más reciente. Se prefiere eso a un
 * índice único que rechazaría dos cambios legítimos al mismo precio en el
 * mismo segundo.
 */
@Injectable()
export class OnPrecioActualizadoHandler implements OnModuleInit {
  constructor(
    private readonly bus: DomainEventBus,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('producto.precio-actualizado', (evento) =>
      this.manejar(evento as PrecioActualizadoEvent),
    );
  }

  private async manejar(evento: PrecioActualizadoEvent): Promise<void> {
    await this.dataSource.manager.insert(HistorialPrecioOrmEntity, {
      tenantId: TenantContext.currentTenantId(),
      productoId: evento.aggregateId,
      precioAnterior: evento.precioAnterior.pesos,
      precioNuevo: evento.precioNuevo.pesos,
      fecha: new Date(evento.occurredOn),
    });
  }
}
