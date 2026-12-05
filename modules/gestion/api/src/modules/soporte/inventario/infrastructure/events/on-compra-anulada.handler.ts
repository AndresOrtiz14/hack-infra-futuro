import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { DomainEvent } from '@shared/domain/domain-event';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { MovimientoStockRepository } from '../../domain/repositories/movimiento-stock.repository';
import { RegistrarSalidaStockUseCase } from '../../application/registrar-salida-stock.use-case';
import { StockNoEncontradoException } from '../../inventario.exceptions';

/** Forma real publicada por `compras` — ver `compra-anulada.event.ts`. */
interface CompraAnuladaEvent extends DomainEvent {
  lineas: Array<{ productoId: string; cantidad: number }>;
}

/**
 * AL ANULAR UNA COMPRA, SU MERCADERÍA SALE DEL STOCK.
 *
 * Antes nadie escuchaba `compra.anulada`: la deuda desaparecía y las unidades
 * se quedaban. Una factura cargada con 120 en vez de 20 dejaba 100 unidades
 * fantasma para siempre.
 *
 * CUÁNTO SALE LO DICE EL KARDEX, NO EL EVENTO. El evento trae la cantidad del
 * papel, que puede venir en bultos ("2 sacos") y no dice nada de lo que se tiró
 * al abrir el cajón. Lo que de verdad entró está en los movimientos con
 * referencia `compra:{id}:{índice}` (y su merma en `…:merma`), así que se
 * deshace exactamente eso: lo que entró menos lo que ya salió como merma. La
 * línea que nunca entró (producto sin ficha) no tiene nada que deshacer.
 *
 * NUNCA SE BORRA LA ENTRADA: se agrega una salida con motivo
 * `anulacion_compra`, y el historial cuenta las dos cosas.
 *
 * Deja pasar el negativo: si parte de esa mercadería ya se vendió, el stock
 * que queda es la verdad (se vendió algo que no entró por esa compra). Negarse
 * dejaría el evento reintentándose para siempre en el buzón.
 *
 * SALE DEL LOCAL DONDE ENTRÓ, no del local de quien anula. Las dos cosas
 * suelen ser la misma, pero en un negocio con dos locales el dueño puede
 * anular desde el mostrador de al lado: sacándolo del local activo, ese local
 * quedaba en negativo y la mercadería fantasma seguía intacta donde estaba.
 * El local donde entró lo dice el kardex, igual que la cantidad.
 *
 * Idempotente por `referenciaId` = `anulacion_compra:{id}:{índice}`.
 *
 * EL COSTO LO DESHACE EL CATÁLOGO, no este handler: ver
 * `OnCompraAnuladaRevertirCostoHandler`. Vuelve al costo de antes solo si esa
 * compra fue el último cambio; si entraron otras compras después, el promedio
 * no se puede desarmar con certeza y queda como estaba.
 */
@Injectable()
export class OnCompraAnuladaHandler implements OnModuleInit {
  private readonly logger = new Logger(OnCompraAnuladaHandler.name);

  constructor(
    private readonly bus: DomainEventBus,
    private readonly movimientos: MovimientoStockRepository,
    private readonly registrarSalida: RegistrarSalidaStockUseCase,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('compra.anulada', (evento) =>
      this.manejar(evento as CompraAnuladaEvent),
    );
  }

  private async manejar(evento: CompraAnuladaEvent): Promise<void> {
    const compra = evento.aggregateId;
    const referencias = evento.lineas.flatMap((_, indice) => [
      `compra:${compra}:${indice}`,
      `compra:${compra}:${indice}:merma`,
    ]);
    const movimientos = await this.movimientos.listarPorReferencias(referencias);
    const porReferencia = new Map(movimientos.map((m) => [m.referenciaId, m]));

    for (const indice of evento.lineas.keys()) {
      const entrada = porReferencia.get(`compra:${compra}:${indice}`);
      if (entrada === undefined) continue; // nunca entró: nada que sacar.
      const merma = porReferencia.get(`compra:${compra}:${indice}:merma`)?.cantidad ?? 0;
      const aSacar = entrada.cantidad - merma;
      if (aSacar <= 0) continue;

      const productoId = entrada.productoId.toString();
      const sacar = () =>
        this.registrarSalida.execute({
          productoId,
          cantidad: aSacar,
          motivo: 'anulacion_compra',
          referenciaId: `anulacion_compra:${compra}:${indice}`,
          permitirNegativo: true,
        });
      try {
        // El local de la entrada manda; si no se sabe cuál es, se usa el
        // activo, que es lo que se hacía siempre.
        const local = await this.movimientos.localDeLaReferencia(
          `compra:${compra}:${indice}`,
        );
        await (local === null ? sacar() : SucursalContext.runEn(local, sacar));
      } catch (error) {
        if (error instanceof StockNoEncontradoException) {
          this.logger.warn(
            `Anulación de compra ${compra}: producto ${productoId} ya no tiene ficha de stock, se ignora la línea.`,
          );
          continue;
        }
        this.logger.error(
          `Falló la salida de stock por anulación de compra (compra ${compra})`,
          error instanceof Error ? error.stack : error,
        );
        throw error;
      }
    }
  }
}
