import { Remito } from '../domain/entities/remito.entity';

export interface RemitoDTO {
  id: string;
  clienteId: string;
  numero: number | null;
  estado: string;
  fecha: Date;
  valorizado: boolean;
  total: number | null;
  items: {
    id: string;
    productoId: string | null;
    descripcion: string;
    cantidad: number;
    precioUnitario: number | null;
  }[];
}

export function mapRemitoDTO(remito: Remito): RemitoDTO {
  const total = remito.total();
  return {
    id: remito.id.toString(),
    clienteId: remito.clienteId.toString(),
    numero: remito.numero,
    estado: remito.estado.codigo,
    fecha: remito.fecha,
    valorizado: remito.estaValorizado(),
    total: total ? total.pesos : null,
    items: remito.items.map((item) => ({
      id: item.id.toString(),
      productoId: item.productoId ? item.productoId.toString() : null,
      descripcion: item.descripcion,
      cantidad: item.cantidad,
      precioUnitario: item.precioUnitario ? item.precioUnitario.pesos : null,
    })),
  };
}
