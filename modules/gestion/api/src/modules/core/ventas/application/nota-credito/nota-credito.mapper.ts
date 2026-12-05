import { FormaDevolucion, NotaCredito } from '../../domain/entities/nota-credito.entity';
import { CodigoReferenciaSiiValor } from '../../domain/value-objects/codigo-referencia-sii.vo';
import { LineaVentaDTO } from '../comprobante/comprobante.mapper';

export interface NotaCreditoDTO {
  id: string;
  comprobanteId: string;
  motivo: string;
  /**
   * Cómo se le devuelve la plata: 'efectivo' sale del cajón, 'a_favor' rebaja
   * su cuenta. Viaja para que la pantalla, al reintentar una nota que no salió,
   * sepa si el borrador guardado es el que la persona pide AHORA: sin el dato
   * reusaba el viejo y devolvía en efectivo lo que se pidió dejar a favor.
   */
  formaDevolucion: FormaDevolucion;
  /**
   * Lo que la nota le dice al SII sobre la venta, con el número del SII:
   * 1 anula el documento, 2 corrige texto, 3 corrige montos. Por lo mismo que
   * `formaDevolucion`: una devolución parcial no puede salir con el borrador de
   * una anulación total.
   */
  codRef: CodigoReferenciaSiiValor;
  fecha: string;
  estado: string;
  folio: number | null;
  correlativo: number | null;
  lineas: LineaVentaDTO[];
  totales: {
    netoGravado: number;
    exento: number;
    iva: number;
    total: number;
  };
}

export class NotaCreditoMapper {
  static aDTO(nc: NotaCredito): NotaCreditoDTO {
    const totales = nc.totales();
    return {
      id: nc.id.toString(),
      comprobanteId: nc.comprobanteId.toString(),
      motivo: nc.motivo,
      formaDevolucion: nc.formaDevolucion,
      codRef: nc.codRef.valor,
      fecha: nc.fecha.toISOString(),
      estado: nc.estado.codigo,
      correlativo: nc.correlativo,
      folio: nc.folio,
      lineas: nc.lineas.map((l) => ({
        id: l.id.toString(),
        productoId: l.productoId ? l.productoId.toString() : null,
        descripcion: l.descripcion,
        cantidad: l.cantidad,
        unidadMedida: l.unidadMedida,
        precioUnitario: l.precioUnitario.pesos,
        precioUnitarioBruto: l.precioUnitarioBruto ? l.precioUnitarioBruto.pesos : null,
        tasaIva: l.tasaIva.porcentaje,
        descuento: l.descuento.pesos,
        subtotal: l.subtotal().pesos,
        // Solo en el casco: así la nota que lo devuelve lo devuelve sin IVA.
        ...(l.esGarantiaDeEnvase() ? { garantiaEnvase: true } : {}),
      })),
      totales: {
        netoGravado: totales.netoGravado.pesos,
        exento: totales.exento.pesos,
        iva: totales.iva.pesos,
        total: totales.total.pesos,
      },
    };
  }
}




