import { Injectable } from '@nestjs/common';
import { MedioPagoDeVentaQuery } from '../../../../soporte/tesoreria/infrastructure/persistence/typeorm/medio-pago-de-venta.query';
import { MedioPagoVentaPort, TarjetaDelPago } from '../../application/ports/medio-pago-venta.port';

/** Cumple `MedioPagoVentaPort` con la consulta de lectura de tesorería. */
@Injectable()
export class TesoreriaMedioPagoAdapter extends MedioPagoVentaPort {
  constructor(private readonly consulta: MedioPagoDeVentaQuery) {
    super();
  }

  medioDe(ventaId: string): Promise<string | null> {
    return this.consulta.medioDe(ventaId);
  }

  override tarjetaDe(ventaId: string): Promise<TarjetaDelPago | null> {
    return this.consulta.tarjetaDe(ventaId);
  }
}
