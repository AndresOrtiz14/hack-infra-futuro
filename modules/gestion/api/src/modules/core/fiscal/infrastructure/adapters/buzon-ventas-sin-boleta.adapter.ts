import { Injectable } from '@nestjs/common';
import { ReencolarEventoFracasadoUseCase } from '@shared/infrastructure/outbox/bandeja-de-fracasados.use-cases';
import { VentaDetenidaSinBoleta, VentasSinBoletaPort } from '../../domain/ports/ventas-sin-boleta.port';
import { EstadoDeLasBoletasQuery } from '../persistence/typeorm/estado-de-las-boletas.query';

/**
 * Cumple `VentasSinBoletaPort` con el buzón de eventos: lee las detenidas con
 * la misma consulta que pinta el estado de cada venta, y las devuelve a la cola
 * con el reintento de la bandeja de detenidos, el que ya existía. Ese reintento
 * es condicional y por negocio: dos administradores apretando a la vez
 * devuelven la fila una sola vez.
 */
@Injectable()
export class BuzonVentasSinBoletaAdapter extends VentasSinBoletaPort {
  constructor(
    private readonly estados: EstadoDeLasBoletasQuery,
    private readonly reencolar: ReencolarEventoFracasadoUseCase,
  ) {
    super();
  }

  detenidas(ventaIds: readonly string[] | null): Promise<VentaDetenidaSinBoleta[]> {
    return this.estados.sinBoletaDetenidas(ventaIds, new Date());
  }

  devolverALaCola(filaId: string): Promise<boolean> {
    return this.reencolar.execute(filaId);
  }
}
