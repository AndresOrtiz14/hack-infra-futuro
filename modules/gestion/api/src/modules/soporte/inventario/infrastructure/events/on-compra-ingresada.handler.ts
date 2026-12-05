import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { RegistrarEntradaStockUseCase } from '../../application/registrar-entrada-stock.use-case';
import { RegistrarSalidaStockUseCase } from '../../application/registrar-salida-stock.use-case';
import { StockNoEncontradoException } from '../../inventario.exceptions';

interface LineaCompraDTO {
  productoId?: string | null;
  cantidad: number;
  /** Lo que se tiró al abrir el cajón. Siempre en unidades de venta. */
  descartado?: number;
  /** `true` si `cantidad` viene en bultos y hay que convertirla. */
  enBultos?: boolean;
  /** En qué presentación viene (la caja de 24). */
  presentacionId?: string | null;
  /** El precio de la factura, neto y en la misma unidad que `cantidad`. */
  precioUnitarioNeto?: number;
}

/** Forma real publicada por `compras` — ver `factura-compra.entity.ts` (evento `compra.ingresada`). */
interface CompraIngresadaEvent extends DomainEvent {
  lineas: LineaCompraDTO[];
}

/**
 * Al ingresar una factura de compra, inventario registra la entrada de stock
 * correspondiente por cada línea que referencia un producto de catálogo
 * (spec.md "Eventos escuchados": `compra.ingresada` → `compras` → entradas
 * por origen `compra`). El evento SÍ existe hoy: lo publica
 * `FacturaCompra` al registrarse (ver `factura-compra.entity.ts:66-71`), y
 * `ArticuloCompra`/`LineaCompra` referencia al catálogo por `productoId`.
 *
 * Idempotente por `referenciaId` = `compra:{aggregateId}:{índice de línea}`:
 * `RegistrarEntradaStockUseCase` consulta el kardex (`MovimientoStockRepository
 * .existeConReferencia`) antes de aplicar, así que una reentrega del MISMO
 * evento (camino rápido + outbox, ver `DomainEventBus`) no duplica la
 * entrada. El índice de línea (no solo `productoId`) da granularidad cuando
 * una misma compra tiene dos líneas del mismo producto.
 */
@Injectable()
export class OnCompraIngresadaHandler implements OnModuleInit {
  private readonly logger = new Logger(OnCompraIngresadaHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly registrarEntrada: RegistrarEntradaStockUseCase,
    private readonly registrarSalida: RegistrarSalidaStockUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('compra.ingresada', (evento) =>
      this.manejar(evento as CompraIngresadaEvent),
    );
  }

  private async manejar(evento: CompraIngresadaEvent): Promise<void> {
    for (const [indice, linea] of evento.lineas.entries()) {
      if (!linea.productoId) {
        continue; // renglón sin vínculo a catálogo: no hay stock que mover.
      }
      try {
        await this.registrarEntrada.execute({
          productoId: linea.productoId,
          cantidad: linea.cantidad,
          motivo: 'compra',
          referenciaId: `compra:${evento.aggregateId}:${indice}`,
          // "2 sacos de 25 kg" entran como 50 kg. La cuenta la hace el
          // servidor con la presentación declarada en el producto: la carga
          // manual de mercadería ya lo hacía y esta no, así que la MISMA
          // mercadería entraba distinto según por dónde se cargara.
          enBultos: linea.enBultos === true,
          ...(linea.presentacionId ? { presentacionId: linea.presentacionId } : {}),
          // Con esto el costo del producto se recalcula por promedio ponderado.
          // Las compras que ya estaban encoladas en el outbox no lo traen, y
          // esas simplemente no mueven el costo.
          precioUnitarioNeto: linea.precioUnitarioNeto,
        });
        // LO QUE SE TIRÓ AL ABRIR EL CAJÓN. Entra todo (es lo que se pagó) y
        // sale lo descartado como merma: así el stock queda en lo vendible y la
        // pérdida se ve con su plata en la merma del día, en vez de
        // desaparecer dentro de un stock que nunca cuadra.
        // Lo descartado NO se convierte: va en unidades de venta aunque la
        // cantidad venga en bultos. Nadie tira cajas enteras, tira los tomates
        // podridos que venían adentro.
        //
        // DEJA PASAR EL NEGATIVO (revisión del 28-11-2026). Un producto que ya
        // estaba en -30 recibe 20 y queda en -10: descartar 3 lo deja en -13.
        // Sin esto la salida se rechazaba, el evento fallaba y la factura
        // quedaba a medio entrar, reintentándose para siempre. El negativo no lo
        // inventa el descarte: ya estaba, y lo corrige el próximo conteo.
        const descartado = linea.descartado ?? 0;
        if (descartado > 0) {
          await this.registrarSalida.execute({
            productoId: linea.productoId,
            cantidad: descartado,
            motivo: 'merma',
            referenciaId: `compra:${evento.aggregateId}:${indice}:merma`,
            permitirNegativo: true,
          });
        }
      } catch (error) {
        if (error instanceof StockNoEncontradoException) {
          this.logger.warn(
            `Compra ${evento.aggregateId}: producto ${linea.productoId} sin stock abierto, se ignora la línea.`,
          );
          continue;
        }
        this.logger.error(
          `Falló el ingreso de stock por compra (compra ${evento.aggregateId})`,
          error instanceof Error ? error.stack : error,
        );
        throw error;
      }
    }
  }
}
