import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { ConsultarComprobanteUseCase } from '@modules/ventas/application/comprobante/consultar-comprobante.use-case';
import { MontoDeLaVentaPort, VentaParaCobrar } from '../../application/ports/monto-de-la-venta.port';

/**
 * Lee la venta que se va a cobrar, sin tocar el módulo de ventas: usa su
 * consulta pública (la misma del detalle de la venta, así el total es el del
 * dominio y no una cuenta repetida acá) y lee el local de la fila, que el
 * detalle no expone.
 *
 * Es de solo lectura. El que completa la venta después de cobrar vive aparte.
 */
@Injectable()
export class VentasMontoDeLaVentaAdapter implements MontoDeLaVentaPort {
  constructor(
    private readonly consultar: ConsultarComprobanteUseCase,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async de(ventaId: string): Promise<VentaParaCobrar | null> {
    const venta = await this.consultar.execute(ventaId);
    if (venta === null) {
      return null;
    }
    const filas: Array<{ sucursal_id: string }> = await this.dataSource.query(
      'SELECT sucursal_id FROM comprobantes_venta WHERE id = $1 AND tenant_id = $2',
      [ventaId, TenantContext.currentTenantId()],
    );
    if (filas.length === 0) {
      return null;
    }
    return {
      monto: venta.totales.total,
      estado: venta.estado,
      sucursalId: filas[0].sucursal_id,
      tipoDocumento: venta.tipoDocumento,
      folio: venta.folioAsignado ?? venta.folio,
    };
  }
}
