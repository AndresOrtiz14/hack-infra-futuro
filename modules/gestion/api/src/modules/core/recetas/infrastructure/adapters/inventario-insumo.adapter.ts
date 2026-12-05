import { Injectable, Logger } from '@nestjs/common';
import { RegistrarSalidasStockUseCase } from '@modules/inventario/application/registrar-salidas-stock.use-case';
import { ErrorDeNegocio } from '@shared/error-de-negocio';
import { ErrorDefinitivoDeEvento } from '@shared/infrastructure/outbox/error-definitivo-de-evento';
import { DescontarInsumoPort, SalidaDeInsumo } from '../../application/ports/descontar-insumo.port';

/**
 * Cumple `DescontarInsumoPort` con el inventario.
 *
 * TODO O NADA: los insumos del plato salen en UNA transacción
 * (`RegistrarSalidasStockUseCase`). Antes era un `for` de salidas sueltas, y
 * con eso el fallo del tercer insumo dejaba a los dos primeros ya
 * commiteados — con un insumo que redondea a 0,000 pasaba en CADA plato,
 * todos los días, y el handler que se tragaba el error mataba el reintento:
 * el depósito mentía hasta el próximo inventario a mano.
 *
 * DEJA PASAR EL NEGATIVO, igual que la venta. El plato YA SE COCINÓ: bloquear
 * el botón "Listo" porque el sistema dice que no quedaba carne no devuelve la
 * carne, deja al cocinero trabado en medio del servicio y hace que la cocina
 * termine anotando todo a mano. El stock negativo es la señal honesta de que
 * hay que contar de verdad, y la pantalla de Stock ya la muestra en rojo.
 *
 * Un insumo sin ficha de stock se SALTEA con un aviso en vez de reventar: la
 * receta puede nombrar algo que todavía no se cargó, y frenar el servicio por
 * eso sería peor que no descontarlo. La cantidad que REDONDEA A CERO recibe el
 * mismo trato: la pizca de levadura que explota a 0,000 no es un motivo para
 * dejar sin descontar la harina — se saltea con aviso y el resto sale entero.
 */
@Injectable()
export class InventarioInsumoAdapter implements DescontarInsumoPort {
  private readonly logger = new Logger(InventarioInsumoAdapter.name);

  constructor(private readonly salidas: RegistrarSalidasStockUseCase) {}

  async descontar(salidas: SalidaDeInsumo[]): Promise<void> {
    const descontables: SalidaDeInsumo[] = [];
    for (const item of salidas) {
      // El explotador redondea a tres decimales y el dominio rechaza el cero:
      // sin este salteo, el gramo de especia reventaba el lote entero.
      if (item.cantidad <= 0) {
        this.logger.warn(
          `El insumo ${item.insumoId} explota a una cantidad que redondea a cero: no se descontó (${item.referencia}).`,
        );
        continue;
      }
      descontables.push(item);
    }
    if (descontables.length === 0) return;

    let resultado;
    try {
      resultado = await this.salidas.execute({
        salidas: descontables.map((item) => ({
          productoId: item.insumoId,
          cantidad: item.cantidad,
          referenciaId: item.referencia,
        })),
        motivo: 'receta',
        permitirNegativo: true,
      });
    } catch (error) {
      // Un error de NEGOCIO acá es determinístico: la misma receta va a fallar
      // igual en cada reintento, así que se convierte en el fallo-sin-arreglo
      // que el buzón entiende (P6) — fracasa con aviso en vez de girar para
      // siempre, y desde la bandeja se reencola cuando la receta se corrija.
      // Todo lo demás (la base con un hipo, un lock que esperó de más) se deja
      // subir tal cual: con el lote todo-o-nada el reintento es seguro.
      if (error instanceof ErrorDeNegocio) {
        throw new ErrorDefinitivoDeEvento(
          `No se pudieron descontar los insumos de la receta, y reintentar no lo va a arreglar: ${error.message}`,
        );
      }
      throw error;
    }

    for (const productoId of resultado.sinFicha) {
      this.logger.warn(
        `El insumo ${productoId} no tiene ficha de stock: no se descontó (el resto del plato salió igual).`,
      );
    }
  }
}
