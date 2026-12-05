import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '@modules/catalogo/domain/repositories/producto.repository';
import {
  EnvaseDeProducto,
  EnvaseDeProductoPort,
} from '../../application/ports/envase-de-producto.port';

/** Cumple `EnvaseDeProductoPort` con el catálogo. */
@Injectable()
export class CatalogoEnvaseAdapter implements EnvaseDeProductoPort {
  constructor(
    private readonly productos: ProductoRepository,
  ) {}

  async consultar(productoId: string): Promise<EnvaseDeProducto | null> {
    const producto = await this.productos.buscarPorId(UniqueEntityId.desde(productoId));
    if (producto === null || !producto.tieneEnvaseRetornable()) {
      return null;
    }
    return {
      nombre: producto.nombre,
      precioProducto: producto.precio.pesos,
      deposito: (producto.depositoEnvase as { pesos: number }).pesos,
      tasaIva: producto.tasaIvaDefault.codigo,
    };
  }
}
