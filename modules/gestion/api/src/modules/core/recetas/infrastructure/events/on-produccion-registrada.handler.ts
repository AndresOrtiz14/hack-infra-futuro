import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { ErrorDeNegocio } from '@shared/error-de-negocio';
import { ErrorDefinitivoDeEvento } from '@shared/infrastructure/outbox/error-definitivo-de-evento';
import { ExplotarRecetaService } from '../../application/explotar-receta.service';
import { DescontarInsumoPort } from '../../application/ports/descontar-insumo.port';

/** Forma real de `StockAjustado` (`inventario/domain/events`). */
interface StockAjustadoDTO extends DomainEvent {
  productoId: string;
  delta: number;
  motivo: string;
  referenciaId: string | null;
}

/**
 * CUÁNTA HARINA ME CONSUMIÓ LA HORNEADA.
 *
 * Las recetas nacieron para el restaurant, donde el insumo baja cuando el plato
 * SALE de la cocina. En la panadería el insumo baja cuando se PRODUCE: el
 * panadero termina la horneada y ahí ya gastó la harina, la levadura y la sal,
 * se venda el pan o no. Sin esto, la harina solo bajaba al vender, y el
 * panadero veía stock de harina que en realidad ya estaba amasada.
 *
 * POR QUÉ POR EVENTO Y NO LLAMÁNDOSE DIRECTO: las recetas viven en este módulo
 * y la producción en inventario, que es un módulo de soporte. Que inventario
 * dependiera de acá invertiría la dirección de las dependencias; el evento la
 * deja como está.
 *
 * Idempotente por la referencia del movimiento de producción: el outbox puede
 * reentregar el mismo evento, y sin eso la harina se descontaría dos veces.
 */
@Injectable()
export class OnProduccionRegistradaHandler implements OnModuleInit {
  private readonly logger = new Logger(OnProduccionRegistradaHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly explotar: ExplotarRecetaService,
    private readonly insumos: DescontarInsumoPort,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('stock.ajustado', (evento) => this.manejar(evento as StockAjustadoDTO));
  }

  private async manejar(evento: StockAjustadoDTO): Promise<void> {
    // Solo la PRODUCCIÓN. El mismo evento lo emite cada venta, cada compra y
    // cada ajuste, y descontar insumos ahí sería descontarlos dos veces.
    if (evento.motivo !== 'produccion' || evento.delta <= 0) return;

    try {
      const salidas = await this.explotar.explotar(evento.productoId, evento.delta);
      if (salidas.length === 0) return;
      // Sin referencia del movimiento no hay forma de ser idempotente, y
      // descontar igual sería arriesgarse a hacerlo dos veces: mejor no tocar
      // la harina y que el panadero la ajuste a mano, que es visible.
      const referencia = evento.referenciaId;
      if (referencia === null) {
        this.logger.warn(
          `Producción de ${evento.productoId} sin referencia: no se descontaron los insumos de su receta.`,
        );
        return;
      }
      await this.insumos.descontar(
        salidas.map((i) => ({
          insumoId: i.insumoId,
          cantidad: i.cantidad,
          referencia: `${referencia}:receta:${i.insumoId}`,
        })),
      );
    } catch (error) {
      // EL ERROR YA NO SE TRAGA. La producción no se frena igual (el camino
      // rápido del bus es best-effort y la entrada del pan ya quedó): lo que
      // cambia es que el evento queda PENDIENTE en el buzón y se reintenta —
      // antes el catch de acá lo marcaba como publicado y el descuento a
      // medias no se recuperaba nunca, era el hallazgo P1 del informe de
      // concurrencia. Con el lote todo-o-nada el reintento es seguro, y el
      // fallo determinístico (la receta circular, un dato imposible) fracasa
      // con aviso en la bandeja en vez de girar para siempre.
      this.logger.error(
        `Falló descontar los insumos de la producción de ${evento.productoId}`,
        error instanceof Error ? error.stack : error,
      );
      if (error instanceof ErrorDeNegocio) {
        throw new ErrorDefinitivoDeEvento(
          `No se pudieron descontar los insumos de la producción, y reintentar no lo va a arreglar: ${error.message}`,
        );
      }
      throw error;
    }
  }
}
