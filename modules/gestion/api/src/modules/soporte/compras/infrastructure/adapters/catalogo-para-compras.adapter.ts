import { Injectable } from '@nestjs/common';
import { ProductoRepository } from '@modules/catalogo/domain/repositories/producto.repository';
import { CatalogoParaComprasPort } from '../../application/ports/catalogo-para-compras.port';
import { ProductoParaEmparejar } from '../../domain/factura-del-proveedor/proponer-producto';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import type { CodigoIla } from '@shared/domain/impuesto-a-las-bebidas';

/**
 * Cumple `CatalogoParaComprasPort` con el catálogo del negocio. Se piden todos
 * los activos de una vez: emparejar una factura de sesenta renglones contra un
 * catálogo de dos mil productos es una cuenta de milisegundos, y sesenta
 * consultas a la base no lo serían.
 */
@Injectable()
export class CatalogoParaComprasAdapter implements CatalogoParaComprasPort {
  constructor(private readonly productos: ProductoRepository) {}

  async productosActivos(): Promise<ProductoParaEmparejar[]> {
    const productos = await this.productos.listarActivos();
    return productos.map((p) => ({
      id: p.id.toString(),
      nombre: p.nombre,
      codigos: p.todosLosCodigos.map((c) => c.valor),
      unidadesPorBulto: p.unidadesPorBulto,
      sku: p.sku,
      presentaciones: p.presentaciones.map((presentacion) => ({
        id: presentacion.id,
        codigos: presentacion.codigos.map((c) => c.valor),
      })),
    }));
  }

  async guardarIlaDondeFalte(
    asignaciones: ReadonlyArray<{ productoId: string; codigoIla: CodigoIla }>,
  ): Promise<string[]> {
    const actualizados: string[] = [];
    // Uno por uno y sin cortar al primer error: son pocos (los renglones de
    // una factura que todavía no lo tenían) y cada uno vale por sí solo.
    for (const { productoId, codigoIla } of asignaciones) {
      if (actualizados.includes(productoId)) continue;
      try {
        const producto = await this.productos.buscarPorId(UniqueEntityId.desde(productoId));
        if (producto === null || producto.codigoIla !== null) continue;
        producto.definirCodigoIla(codigoIla);
        await this.productos.guardar(producto);
        actualizados.push(productoId);
      } catch {
        // Completar la ficha es una ayuda; la compra ya está cargada.
      }
    }
    return actualizados;
  }
}
