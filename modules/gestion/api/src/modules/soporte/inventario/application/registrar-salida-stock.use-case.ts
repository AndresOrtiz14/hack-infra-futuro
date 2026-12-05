import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { MotivoMovimiento } from '../domain/value-objects/motivo-movimiento.vo';
import { StockRepository } from '../domain/repositories/stock.repository';
import { MovimientoStockRepository } from '../domain/repositories/movimiento-stock.repository';
import { StockNoEncontradoException } from '../inventario.exceptions';
import { UMBRAL_DE_DIFERENCIA_POR_DEFECTO, UmbralDeDiferencia, medirLaDiferencia } from '../domain/diferencia-grande';
import { DiferenciaGrandeEnElStock } from '../domain/events/diferencia-grande.event';
import { ProductosDelTraspasoPort } from './ports/productos-del-traspaso.port';

export interface RegistrarSalidaStockInput {
  productoId: string;
  cantidad: number;
  /** Código de motivo: venta, remito, ajuste_manual, etc. */
  motivo: string;
  /**
   * Id del documento origen (ej. `venta:{comprobanteId}:{numeroLinea}`,
   * `remito:{remitoId}:{indiceItem}`), OPCIONAL: la usan los handlers de
   * eventos para ser idempotentes ante reentrega (ver `DomainEventBus`) — si
   * ya existe un movimiento con esa referencia, la salida se ignora (no-op)
   * en vez de duplicar el descuento. El uso manual desde HTTP no la manda y
   * funciona exactamente igual que antes.
   */
  referenciaId?: string;
  /**
   * RN-02 (spec.md, inventario): deja pasar la salida aunque el stock quede
   * negativo. Solo lo usa el handler de venta (`comprobante.emitido`) — la
   * salida manual HTTP y el handler de remitos NO lo mandan, así que siguen
   * rechazando negativo como siempre. Ver el comentario de
   * `StockProducto.registrarSalida` para el detalle de la regla.
   */
  permitirNegativo?: boolean;
  /**
   * LA SALIDA A MANO GRANDE AVISA AL DUEÑO (revisión del 28-11-2026, #113),
   * con el mismo aviso y el mismo umbral que la diferencia grande del conteo
   * (`diferencia-grande.ts`). Lo manda solo la ruta de la salida a mano, con el
   * local donde se anotó: las salidas de la venta o del remito no avisan.
   */
  avisarSiEsGrande?: { sucursalId: string | null };
}

/**
 * Igual que en la entrada: "se descontó" o "ya estaba descontado", que es lo
 * que pasa cuando la misma clave llega dos veces. La pantalla lo necesita para
 * no decir que falló algo que ya había quedado hecho.
 */
export type ResultadoSalidaStock = 'registrado' | 'ya-estaba';

/** Descuenta stock (venta, remito…); por defecto el dominio impide dejarlo negativo (RN-02 lo excepciona para venta). */
export class RegistrarSalidaStockUseCase {
  constructor(
    private readonly stocks: StockRepository,
    private readonly movimientos: MovimientoStockRepository,
    private readonly publisher: EventPublisher,
    /** El nombre y el costo del producto, para valorizar la salida a mano. Opcional para los tests de antes. */
    private readonly productos?: ProductosDelTraspasoPort,
    private readonly umbral: () => UmbralDeDiferencia = () => UMBRAL_DE_DIFERENCIA_POR_DEFECTO,
  ) {}

  async execute(input: RegistrarSalidaStockInput): Promise<ResultadoSalidaStock> {
    // Todo adentro de la sección crítica: leer, chequear la referencia,
    // descontar y escribir. Antes esto se hacía en pasos sueltos y sin lock, y
    // dos cajas vendiendo el mismo producto leían el mismo stock, cada una
    // calculaba lo suyo y la segunda pisaba a la primera: se vendían dos
    // unidades y el stock bajaba una.
    let saldoAntes: number | null = null;
    const resultado = await this.stocks.aplicarMovimientoAtomico(
      UniqueEntityId.desde(input.productoId),
      input.referenciaId ?? null,
      (stock) => {
        saldoAntes = stock.cantidad;
        return stock.registrarSalida(
          input.cantidad,
          MotivoMovimiento.desdeCodigo(input.motivo),
          input.referenciaId ?? null,
          input.permitirNegativo ?? false,
        );
      },
    );

    if (resultado.estado === 'stock-no-encontrado') {
      throw new StockNoEncontradoException(input.productoId);
    }
    if (resultado.estado === 'ya-aplicado') {
      return 'ya-estaba'; // reentrega del mismo evento: no se descuenta de nuevo.
    }
    // Los eventos se publican DESPUÉS de commitear, no adentro: el repositorio
    // ya los dejó en el outbox, así que un fallo acá no los pierde.
    await this.publisher.publish(resultado.stock.pullDomainEvents());
    if (input.avisarSiEsGrande !== undefined) {
      await this.avisarSiEsGrande(input, saldoAntes ?? resultado.stock.cantidad + input.cantidad);
    }
    return 'registrado';
  }

  private async avisarSiEsGrande(input: RegistrarSalidaStockInput, saldoAntes: number): Promise<void> {
    if (this.productos === undefined) return;
    const datos = (await this.productos.datos([input.productoId])).get(input.productoId);
    const medida = medirLaDiferencia(
      [
        {
          productoId: input.productoId,
          descripcion: datos?.nombre ?? 'Producto',
          diferencia: -input.cantidad,
          saldoAntes,
          costo: datos?.costo ?? null,
        },
      ],
      this.umbral(),
    );
    if (!medida.grande) return;
    await this.publisher.publish([
      new DiferenciaGrandeEnElStock(
        // Una por salida: con la clave de la pantalla, el reintento no avisa dos veces.
        `merma:${input.productoId}:${input.referenciaId ?? new Date().toISOString()}`,
        'merma',
        medida.plata,
        medida.plataMovida,
        medida.porcentaje,
        medida.productos,
        medida.productos.length,
        input.avisarSiEsGrande?.sucursalId ?? null,
      ),
    ]);
  }
}
