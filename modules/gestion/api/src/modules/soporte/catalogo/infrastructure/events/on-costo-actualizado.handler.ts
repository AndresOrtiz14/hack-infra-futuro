import { Injectable, OnModuleInit } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { HistorialCostoOrmEntity } from '../persistence/typeorm/historial-costo.orm-entity';

/** Forma real de `producto.costo-actualizado` (los `Money` serializan como `{ pesos }`). */
interface CostoActualizadoEvent extends DomainEvent {
  costoAnterior: { pesos: number } | null;
  costoNuevo: { pesos: number };
  origen: string;
  /** El renglón ya lo escribió quien cambió el costo (ver `CostoActualizado.historialEscrito`). */
  historialEscrito?: boolean;
}

/**
 * Anota cada cambio de costo en el historial, con de dónde salió.
 *
 * Desde que una compra recalcula el costo sola, el número se mueve sin que
 * nadie lo toque. Sin este rastro, el comerciante que abre la ficha y ve un
 * costo distinto al que cargó no tiene forma de saber si se equivocó, si lo
 * cambió un compañero, o si fue la factura del martes. Y esa duda es
 * exactamente la que hace que deje de creerle al sistema.
 *
 * El evento se publica SOLO cuando el costo cambió de verdad (lo decide el
 * agregado), así que acá no hace falta comparar nada: si llegó, hubo cambio.
 *
 * Mismo criterio de idempotencia que el historial de precios: una reentrega
 * dejaría una fila repetida con el mismo par de costos y la misma fecha, que se
 * lee como un solo cambio. Se prefiere eso a un índice único que rechazaría dos
 * cambios legítimos al mismo costo en el mismo segundo.
 */
@Injectable()
export class OnCostoActualizadoHandler implements OnModuleInit {
  constructor(
    private readonly bus: DomainEventBus,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('producto.costo-actualizado', (evento) =>
      this.manejar(evento as CostoActualizadoEvent),
    );
  }

  private async manejar(evento: CostoActualizadoEvent): Promise<void> {
    // La compra, su anulación y la nota de crédito escriben su renglón (con la
    // marca de idempotencia) en la misma transacción del costo: otro sería doble.
    if (evento.historialEscrito === true) return;
    await this.dataSource.manager.insert(HistorialCostoOrmEntity, {
      tenantId: TenantContext.currentTenantId(),
      productoId: evento.aggregateId,
      costoAnterior: evento.costoAnterior?.pesos ?? null,
      costoNuevo: evento.costoNuevo.pesos,
      origen: evento.origen,
      fecha: new Date(evento.occurredOn),
    });
  }
}
