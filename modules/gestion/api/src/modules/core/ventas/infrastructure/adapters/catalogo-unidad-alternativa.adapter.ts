import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '@modules/catalogo/domain/repositories/producto.repository';
import {
  UnidadAlternativaDeProducto,
  UnidadAlternativaPort,
} from '../../application/ports/unidad-alternativa.port';

/** Cumple `UnidadAlternativaPort` con el catálogo. */
@Injectable()
export class CatalogoUnidadAlternativaAdapter implements UnidadAlternativaPort {
  constructor(private readonly productos: ProductoRepository) {}

  async consultar(productoId: string): Promise<UnidadAlternativaDeProducto | null> {
    const producto = await this.productos.buscarPorId(UniqueEntityId.desde(productoId));
    if (producto === null || !producto.seVendeEnDosUnidades()) {
      return null;
    }
    return {
      nombre: producto.nombre,
      unidad: producto.unidadAlternativa as string,
      precio: (producto.precioUnidadAlternativa as { pesos: number }).pesos,
      equivalencia: producto.equivalenciaUnidadAlternativa as number,
      tasaIva: producto.tasaIvaDefault.codigo,
    };
  }
}
