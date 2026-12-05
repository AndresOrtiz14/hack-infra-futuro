import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { MovimientoStockRepository } from '../../domain/repositories/movimiento-stock.repository';
import { RegistrarEntradaStockUseCase } from '../../application/registrar-entrada-stock.use-case';
import { StockNoEncontradoException } from '../../inventario.exceptions';

/** Forma real publicada por `ventas` — ver `comprobante-anulado.event.ts`. */
interface ComprobanteAnuladoEvent extends DomainEvent {
  clienteId: string;
  folio: number;
}

/**
 * AL ANULAR UNA VENTA, SU MERCADERÍA VUELVE AL ESTANTE (punto 2: la boleta que
 * el SII rechazó y se anula).
 *
 * Antes este handler solo dejaba un aviso en el log: el evento no trae las
 * líneas, y anular una venta rechazada dejaba el stock descontado para siempre.
 *
 * CUÁNTO VUELVE LO DICE EL KARDEX, NO EL EVENTO, igual que al anular una
 * compra: lo que salió con la venta son los movimientos `venta:{id}:{línea}`
 * (y los insumos de las recetas, `venta:{id}:{línea}:receta:{insumo}`). Se
 * repone exactamente eso. Un borrador descartado no tiene ninguno: no hay
 * nada que hacer, y por eso no hace falta mirar el estado.
 *
 * VUELVE AL LOCAL DONDE SALIÓ, no al local de quien anula. El administrador
 * puede anular desde el consolidado o desde el local de al lado; reponiendo en
 * el activo, ese local quedaba con mercadería de más y el de la venta con la
 * que nunca volvió.
 *
 * NUNCA SE BORRA LA SALIDA: se agrega una entrada con motivo
 * `anulacion_venta`. Idempotente por `anulacion-venta:{id}:{lo mismo}`: el
 * camino rápido y el buzón no reponen dos veces.
 */
@Injectable()
export class OnComprobanteAnuladoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnComprobanteAnuladoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly movimientos: MovimientoStockRepository,
    private readonly registrarEntrada: RegistrarEntradaStockUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('comprobante.anulado', (evento) =>
      this.manejar(evento as ComprobanteAnuladoEvent),
    );
  }

  private async manejar(evento: ComprobanteAnuladoEvent): Promise<void> {
    const prefijo = `venta:${evento.aggregateId}:`;
    const salieron = await this.movimientos.conLocalPorPrefijo(prefijo);

    for (const { movimiento, local } of salieron) {
      if (!movimiento.tipo.esSalida() || movimiento.referenciaId === null) continue;
      const productoId = movimiento.productoId.toString();
      const reponer = () =>
        this.registrarEntrada.execute({
          productoId,
          cantidad: movimiento.cantidad,
          motivo: 'anulacion_venta',
          referenciaId: `anulacion-venta:${evento.aggregateId}:${movimiento.referenciaId!.slice(prefijo.length)}`,
        });
      try {
        await (local === null ? reponer() : SucursalContext.runEn(local, reponer));
      } catch (error) {
        if (error instanceof StockNoEncontradoException) {
          // El producto se dio de baja después de la venta: la anulación no
          // puede fallar por eso.
          this.logger.warn(
            `Anulación de la venta ${evento.aggregateId}: producto ${productoId} ya no tiene ficha de stock, no se repone.`,
          );
          continue;
        }
        this.logger.error(
          `Falló la reposición de stock por la anulación de la venta ${evento.aggregateId}`,
          error instanceof Error ? error.stack : error,
        );
        throw error;
      }
    }
  }
}
