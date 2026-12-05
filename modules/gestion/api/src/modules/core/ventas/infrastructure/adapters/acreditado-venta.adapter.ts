import { Injectable } from '@nestjs/common';
import { AcreditadoVentaPort } from '../../application/ports/acreditado-venta.port';
import { AcreditadoPorVentaQuery } from '../persistence/typeorm/acreditado-por-venta.query';

/** Cumple `AcreditadoVentaPort` con la consulta de lectura de ventas. */
@Injectable()
export class AcreditadoVentaAdapter implements AcreditadoVentaPort {
  constructor(private readonly consulta: AcreditadoPorVentaQuery) {}

  porVenta(ventaIds: readonly string[]): Promise<Map<string, number>> {
    return this.consulta.porVenta(ventaIds);
  }
}
