import { Injectable } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProductoRepository } from '@modules/catalogo/domain/repositories/producto.repository';
import { PrecioClienteRepository } from '@modules/catalogo/domain/repositories/precio-cliente.repository';
import { ResolverPrecioUseCase } from '@modules/catalogo/application/precio-cliente/resolver-precio.use-case';
import {
  DatosDeVentaDelProducto,
  ParaQuienEsElPrecio,
  PreciosDelCatalogoPort,
} from '../../application/ports/precios-del-catalogo.port';

/**
 * Cumple `PreciosDelCatalogoPort` con el catálogo. Un pedido trae pocos
 * renglones: uno por uno.
 *
 * EL PRECIO ES EL MISMO QUE EN EL MOSTRADOR (re-auditoría del 19-10, y el
 * precio pactado por decisión del dueño el 23-10): el pactado con ese cliente
 * si lo hay, si no el escalón mayorista que alcanza la cantidad, y si no el de
 * lista. Antes el pedido tomaba siempre el de lista: al almacén que compra por
 * caja se le cobraba como a quien lleva una botella.
 */
@Injectable()
export class CatalogoPreciosAdapter implements PreciosDelCatalogoPort {
  private readonly resolver: ResolverPrecioUseCase;

  constructor(
    private readonly productos: ProductoRepository,
    preciosDeCliente: PrecioClienteRepository,
  ) {
    this.resolver = new ResolverPrecioUseCase(productos, preciosDeCliente);
  }

  async datosDe(productoIds: string[], paraQuien?: ParaQuienEsElPrecio): Promise<Map<string, DatosDeVentaDelProducto>> {
    const datos = new Map<string, DatosDeVentaDelProducto>();
    for (const id of new Set(productoIds)) {
      const producto = await this.productos.buscarPorId(UniqueEntityId.desde(id));
      if (producto === null) continue;
      const resuelto = await this.resolver.execute({
        productoId: id,
        clienteId: paraQuien?.clienteId ?? null,
        cantidad: paraQuien?.cantidades?.get(id) ?? 1,
      });
      datos.set(id, { precio: resuelto.precio, tasaIva: producto.tasaIvaDefault.codigo });
    }
    return datos;
  }
}
