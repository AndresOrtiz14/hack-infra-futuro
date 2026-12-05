import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { MovimientoStockRepository } from '@modules/inventario/domain/repositories/movimiento-stock.repository';
import { StockRepository } from '@modules/inventario/domain/repositories/stock.repository';
import { RegistrarEntradaStockUseCase } from '@modules/inventario/application/registrar-entrada-stock.use-case';
import { RegistrarSalidaStockUseCase } from '@modules/inventario/application/registrar-salida-stock.use-case';
import { StockNoEncontradoException } from '@modules/inventario/inventario.exceptions';
import { RecepcionDeMercaderiaPort } from '../../application/ports/recepcion-de-mercaderia.port';

/**
 * Cumple `RecepcionDeMercaderiaPort` leyendo el kardex.
 *
 * La referencia con la que el ingreso por compra escribe cada movimiento es
 * `compra:{facturaId}:{índice de línea}` (ver `on-compra-ingresada.handler`).
 * Acá se arman esas mismas referencias y se busca cuáles existen: la que existe
 * entró, la que no, no. No hay más magia, y esa es la gracia.
 */
@Injectable()
export class InventarioRecepcionAdapter implements RecepcionDeMercaderiaPort {
  constructor(
    private readonly movimientos: MovimientoStockRepository,
    private readonly stocks: StockRepository,
    private readonly entrada: RegistrarEntradaStockUseCase,
    private readonly salida: RegistrarSalidaStockUseCase,
  ) {}

  async loQueEntro(facturaId: string, cantidadDeLineas: number): Promise<Map<number, number>> {
    const referencias = Array.from(
      { length: cantidadDeLineas },
      (_, indice) => `compra:${facturaId}:${indice}`,
    );
    const movimientos = await this.movimientos.listarPorReferencias(referencias);
    const porLinea = new Map<number, number>();
    for (const movimiento of movimientos) {
      const indice = Number(movimiento.referenciaId?.split(':').at(-1));
      if (Number.isInteger(indice)) porLinea.set(indice, movimiento.cantidad);
    }
    return porLinea;
  }

  async intentarIngresar(input: {
    facturaId: string;
    indice: number;
    productoId: string;
    cantidad: number;
    enBultos: boolean;
    presentacionId?: string | null;
    descartado: number;
    precioUnitarioNeto: number;
  }): Promise<boolean> {
    // Las MISMAS referencias que usó el ingreso original. Es lo que hace que
    // reintentar sea inofensivo: el kardex ya sabe ignorar la repetida.
    const referencia = `compra:${input.facturaId}:${input.indice}`;
    try {
      await this.entrada.execute({
        productoId: input.productoId,
        cantidad: input.cantidad,
        motivo: 'compra',
        referenciaId: referencia,
        enBultos: input.enBultos,
        presentacionId: input.presentacionId ?? null,
        precioUnitarioNeto: input.precioUnitarioNeto,
      });
      if (input.descartado > 0) {
        await this.salida.execute({
          productoId: input.productoId,
          cantidad: input.descartado,
          motivo: 'merma',
          referenciaId: `${referencia}:merma`,
        });
      }
      return true;
    } catch (error) {
      // Sigue sin ficha: el motivo todavía no se arregló. No es un error del
      // sistema y no tiene por qué reventarle la pantalla a nadie.
      if (error instanceof StockNoEncontradoException) return false;
      throw error;
    }
  }

  async losQueLlevanExistencias(productoIds: string[]): Promise<Set<string>> {
    const conFicha = new Set<string>();
    for (const id of new Set(productoIds)) {
      const ficha = await this.stocks.buscarPorProducto(UniqueEntityId.desde(id));
      if (ficha !== null) conFicha.add(id);
    }
    return conFicha;
  }
}
