import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { productosApagadosEnElLocal } from '@shared/infrastructure/persistence/sql/productos-apagados-en-el-local';
import { ProductoApagadoEnElLocalPort } from '../../application/ports/producto-apagado-en-el-local.port';

/**
 * Cumple `ProductoApagadoEnElLocalPort` con la marca de la ficha de stock del
 * local de la venta. Sin un local concreto ("Todos los locales") no hay a qué
 * local preguntarle, y no se frena nada.
 */
@Injectable()
export class ProductoApagadoEnElLocalAdapter implements ProductoApagadoEnElLocalPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async apagados(productoIds: readonly string[]): Promise<string[]> {
    const local = SucursalContext.filtro();
    if (local === null) return [];
    const filas = await productosApagadosEnElLocal(this.dataSource, TenantContext.currentTenantId(), local, productoIds);
    return filas.map((f) => f.nombre);
  }
}
