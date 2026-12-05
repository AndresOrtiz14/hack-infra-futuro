import { NotaDebito } from '../../domain/entities/nota-debito.entity';
import { LineaVentaDTO } from '../comprobante/comprobante.mapper';

export interface NotaDebitoDTO {
  id: string;
  comprobanteId: string;
  motivo: string;
  /** Qué hace con la venta (1 anula, 2 corrige el texto, 3 corrige los montos): va en el papel. */
  codRef: number;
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

export class NotaDebitoMapper {
  static aDTO(nd: NotaDebito): NotaDebitoDTO {
    const totales = nd.totales();
    return {
      id: nd.id.toString(),
      comprobanteId: nd.comprobanteId.toString(),
      motivo: nd.motivo,
      codRef: nd.codRef.valor,
      fecha: nd.fecha.toISOString(),
      estado: nd.estado.codigo,
      correlativo: nd.correlativo,
      folio: nd.folio,
      lineas: nd.lineas.map((l) => ({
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




