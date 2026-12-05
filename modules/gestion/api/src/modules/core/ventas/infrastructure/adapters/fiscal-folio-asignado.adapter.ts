import { Injectable } from '@nestjs/common';
import { FoliosPorOrigenQuery } from '../../../fiscal/infrastructure/persistence/typeorm/folios-por-origen.query';
import { FolioAsignadoVentaPort } from '../../application/ports/folio-asignado-venta.port';

/** Cumple `FolioAsignadoVentaPort` leyendo el documento tributario de cada venta. */
@Injectable()
export class FiscalFolioAsignadoAdapter implements FolioAsignadoVentaPort {
  constructor(private readonly folios: FoliosPorOrigenQuery) {}

  porVenta(ventaIds: readonly string[]): Promise<Map<string, number>> {
    return this.folios.foliosDe(ventaIds);
  }
}
