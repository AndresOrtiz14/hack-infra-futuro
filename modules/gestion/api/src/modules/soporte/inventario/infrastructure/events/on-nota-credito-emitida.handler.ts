import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { RegistrarEntradaStockUseCase } from '../../application/registrar-entrada-stock.use-case';
import { RegistrarSalidaStockUseCase } from '../../application/registrar-salida-stock.use-case';
import { StockNoEncontradoException } from '../../inventario.exceptions';

/** Espejo de `LineaFiscalSnapshot` (ver `core/ventas/domain/snapshot-fiscal.ts`). */
interface LineaFiscalSnapshotDTO {
  numeroLinea: number;
  cantidad: number;
  productoId: string | null;
}

/** Forma real de `NotaCreditoEmitida` (`core/ventas/domain/events`). */
interface NotaCreditoEmitidaDTO extends DomainEvent {
  comprobanteId: string;
  snapshot: { lineas: LineaFiscalSnapshotDTO[] };
  /** Ver `LoQueVuelveAlStock` en ventas. Ausente en las notas de antes del 29-11-2026. */
  alStock?: { vuelveAlEstante: boolean; lineas: Array<{ numeroLinea: number; cantidad: number }> };
}

/**
 * La mercadería devuelta vuelve al estante: escucha `nota-credito.emitida` y
 * repone el stock de cada línea acreditada.
 *
 * POR QUÉ EXISTE ESTE HANDLER (y no alcanzaba con el de anulación):
 * `OnComprobanteAnuladoHandler` no puede reponer porque `ComprobanteAnulado`
 * no lleva las líneas — lo dice su propio doc-comment. Pero en Chile una venta
 * ya emitida no se "anula": se acredita con una NOTA DE CRÉDITO, y ese evento
 * **sí** trae el snapshot fiscal completo con `productoId` y cantidad por
 * línea. O sea que el camino real de la devolución siempre tuvo el dato; solo
 * faltaba escucharlo. Hasta acá cada devolución dejaba el inventario
 * descuadrado en silencio hasta que alguien hiciera un ajuste a mano.
 *
 * Es simétrico a `OnComprobanteEmitidoHandler`: lo que la venta descontó, la
 * nota de crédito lo devuelve. Y sirve igual para la devolución PARCIAL: el
 * snapshot lleva solo las líneas y cantidades que se acreditaron.
 *
 * `referenciaId` incluye el id de la NC y el número de línea: es la misma
 * convención del descuento y da idempotencia si el bus reentrega el evento.
 */
@Injectable()
export class OnNotaCreditoEmitidaHandler implements OnModuleInit {
  private readonly logger = new Logger(OnNotaCreditoEmitidaHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly registrarEntrada: RegistrarEntradaStockUseCase,
    /** Para la merma de lo que volvió roto. Sin él (pruebas de antes), solo repone. */
    @Optional() private readonly registrarSalida?: RegistrarSalidaStockUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('nota-credito.emitida', (evento) =>
      this.manejar(evento as NotaCreditoEmitidaDTO),
    );
  }

  private async manejar(evento: NotaCreditoEmitidaDTO): Promise<void> {
    // CON TOPE POR RENGLÓN Y CON LA CASILLA "VUELVE AL ESTANTE" (29-11-2026).
    // Ventas dice cuánto de cada renglón puede volver (nunca más de lo
    // vendido) y si vuelve al estante. Las notas de antes no lo traen: ahí se
    // repone lo del snapshot, como siempre.
    const alStock = evento.alStock;
    const tope = new Map((alStock?.lineas ?? []).map((l) => [l.numeroLinea, l.cantidad]));
    for (const linea of evento.snapshot?.lineas ?? []) {
      if (!linea.productoId) {
        // Renglón libre: no hay ficha de stock que reponer.
        continue;
      }
      const cantidad = alStock === undefined ? linea.cantidad : (tope.get(linea.numeroLinea) ?? 0);
      // Lo que pasaba de lo vendido no vuelve a ningún lado: nunca salió.
      if (cantidad <= 0) continue;
      const referenciaId = `nota-credito:${evento.aggregateId}:${linea.numeroLinea}`;
      try {
        await this.registrarEntrada.execute({
          productoId: linea.productoId,
          cantidad,
          motivo: 'anulacion_venta',
          referenciaId,
        });
        // VOLVIÓ ROTO: entra y sale como merma, igual que lo que vuelve en el
        // camión del reparto. El stock queda igual, pero el kardex dice qué
        // pasó y "cuánto se perdió" lo cuenta.
        if (alStock?.vuelveAlEstante === false && this.registrarSalida !== undefined) {
          await this.registrarSalida.execute({
            productoId: linea.productoId,
            cantidad,
            motivo: 'merma',
            referenciaId: `${referenciaId}:merma`,
            // Sale lo mismo que acaba de entrar: si el stock ya estaba bajo
            // cero (RN-02), la merma no puede quedar sin anotar por eso.
            permitirNegativo: true,
          });
        }
      } catch (error) {
        if (error instanceof StockNoEncontradoException) {
          // El producto pudo haberse dado de baja después de la venta: la
          // devolución no puede fallar por eso, se deja el rastro y sigue.
          this.logger.warn(
            `Nota de crédito ${evento.aggregateId}: producto ${linea.productoId} sin ficha de stock, no se repone esa línea.`,
          );
          continue;
        }
        this.logger.error(
          `Falló la reposición de stock por nota de crédito ${evento.aggregateId}`,
          error instanceof Error ? error.stack : error,
        );
        throw error;
      }
    }
  }
}
