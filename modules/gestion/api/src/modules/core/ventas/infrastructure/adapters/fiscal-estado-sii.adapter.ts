import { Injectable } from '@nestjs/common';
import { EstadoDeLasBoletasQuery } from '../../../fiscal/infrastructure/persistence/typeorm/estado-de-las-boletas.query';
import { EstadoSiiLeido, EstadoSiiVentaPort } from '../../application/ports/estado-sii-venta.port';

/** Cumple `EstadoSiiVentaPort` leyendo el documento, su sobre y su intento en el buzón. */
@Injectable()
export class FiscalEstadoSiiAdapter implements EstadoSiiVentaPort {
  constructor(private readonly estados: EstadoDeLasBoletasQuery) {}

  porVenta(ventaIds: readonly string[]): Promise<Map<string, EstadoSiiLeido>> {
    return this.estados.porVenta(ventaIds, new Date());
  }
}
