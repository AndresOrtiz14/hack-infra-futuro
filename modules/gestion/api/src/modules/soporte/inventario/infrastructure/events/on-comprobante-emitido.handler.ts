import { Injectable, Logger, OnModuleInit, Optional } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { RegistrarSalidaStockUseCase } from '../../application/registrar-salida-stock.use-case';
import { AbrirStockProductoUseCase } from '../../application/abrir-stock-producto.use-case';
import {
  ProductoSinFichaDeStockException,
  StockNoEncontradoException,
  StockYaAbiertoException,
} from '../../inventario.exceptions';

interface MoneyDTO {
  pesos: number;
}

/**
 * Forma real de `SnapshotFiscal['lineas']` (ver
 * `src/modules/core/ventas/domain/snapshot-fiscal.ts` →
 * `LineaFiscalSnapshot`/`construirSnapshotFiscal`). `productoId` viaja en el
 * snapshot desde que `construirSnapshotFiscal` copia `LineaVenta.productoId`;
 * sigue siendo `null` para renglones libres (sin vínculo a catálogo).
 */
interface LineaFiscalSnapshotDTO {
  numeroLinea: number;
  cantidad: number;
  precioUnitario: MoneyDTO;
  montoLinea: MoneyDTO;
  productoId?: string | null;
}

interface ComprobanteEmitidoEvent extends DomainEvent {
  tipoDocumento: string;
  numero: number;
  snapshot: { lineas: LineaFiscalSnapshotDTO[] };
  /** La guía de despacho que esta venta factura, si viene de una. */
  remitoOrigenId?: string | null;
}

/**
 * Al emitirse un comprobante de venta, inventario descuenta stock por cada
 * línea vendida que referencie un producto de catálogo (spec.md "Eventos
 * escuchados").
 *
 * Idempotente por `referenciaId` = `venta:{aggregateId}:{numeroLinea}`:
 * `RegistrarSalidaStockUseCase` consulta el kardex
 * (`MovimientoStockRepository.existeConReferencia`) antes de aplicar, así que
 * una reentrega del MISMO `comprobante.emitido` (camino rápido + outbox, ver
 * `DomainEventBus`) no descuenta el stock dos veces. `numeroLinea` es estable
 * entre entregas porque es 1-based y determinístico
 * (`construirSnapshotFiscal` lo arma con `indice + 1` sobre las mismas líneas
 * congeladas del comprobante).
 *
 * RN-02 (spec.md, inventario): "Stock Negativo Permitido" — la venta ya se
 * emitió (el comprobante fiscal es un hecho consumado en OTRO módulo) y no
 * puede fallar ni saltearse el descuento solo porque el kardex esté
 * desactualizado respecto de la bodega física. Por eso pasa
 * `permitirNegativo: true`: el saldo puede quedar bajo cero y eso queda
 * trazado en el propio movimiento como señal de que hace falta reponer.
 */
@Injectable()
export class OnComprobanteEmitidoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnComprobanteEmitidoHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly registrarSalida: RegistrarSalidaStockUseCase,
    /**
     * Para abrirle la ficha al producto que se vende en un local donde no la
     * tenía (24-10-2026). Opcional para los tests de antes: sin él, la línea
     * se salta como antes.
     */
    @Optional() private readonly abrirStock?: AbrirStockProductoUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('comprobante.emitido', (evento) =>
      this.manejar(evento as ComprobanteEmitidoEvent),
    );
  }

  private async manejar(evento: ComprobanteEmitidoEvent): Promise<void> {
    if (evento.remitoOrigenId) {
      // La mercadería SALIÓ cuando se emitió la guía, y ahí ya se descontó
      // (`OnRemitoEmitidoHandler`). Descontar de nuevo al facturarla dejaba el
      // stock en la mitad de lo que había, y el dueño reponía lo que ya tenía.
      this.logger.debug(
        `Comprobante ${evento.aggregateId}: factura la guía ${evento.remitoOrigenId}, el stock ya se descontó al despacharla.`,
      );
      return;
    }
    for (const linea of evento.snapshot.lineas) {
      if (!linea.productoId) {
        // Línea manual/libre, sin vínculo a catálogo — no hay nada que descontar.
        continue;
      }
      const salida = {
        productoId: linea.productoId,
        cantidad: linea.cantidad,
        motivo: 'venta',
        referenciaId: `venta:${evento.aggregateId}:${linea.numeroLinea}`,
        permitirNegativo: true, // RN-02: la venta nunca queda sin descontar por falta de stock.
      };
      try {
        await this.registrarSalida.execute(salida);
      } catch (error) {
        if (error instanceof StockNoEncontradoException) {
          // EL PRODUCTO NO TENÍA FICHA EN ESTE LOCAL (24-10-2026): se creó
          // mientras el local estaba cerrado, o la ficha nunca se abrió. Antes
          // la venta quedaba sin descontar y solo dejaba esta línea en el log;
          // ahora se le abre la ficha en 0 y se descuenta, aunque quede en
          // negativo (RN-02), que es la señal de que hay que contarlo.
          if (await this.abrirFicha(linea.productoId)) {
            await this.registrarSalida.execute(salida);
            continue;
          }
          this.logger.warn(
            `Comprobante ${evento.aggregateId}: producto ${linea.productoId} sin stock abierto, se ignora la línea.`,
          );
          continue;
        }
        this.logger.error(
          `Falló el descuento de stock por venta (comprobante ${evento.aggregateId})`,
          error instanceof Error ? error.stack : error,
        );
        throw error;
      }
    }
  }

  /**
   * Le abre la ficha en 0 en el local de la venta. `true` si quedó abierta
   * (por esta llamada o por otra que llegó primero); `false` si el producto
   * no lleva stock propio (lo arma la cocina: bajan sus insumos por la receta).
   */
  private async abrirFicha(productoId: string): Promise<boolean> {
    if (this.abrirStock === undefined) return false;
    try {
      await this.abrirStock.execute({ productoId });
      return true;
    } catch (error) {
      if (error instanceof StockYaAbiertoException) return true;
      if (error instanceof ProductoSinFichaDeStockException) return false;
      throw error;
    }
  }
}
