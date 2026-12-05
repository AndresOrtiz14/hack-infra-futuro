import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { Promocion, TipoPromocion } from '../../../domain/entities/promocion.entity';
import { PromocionRepository } from '../../../domain/repositories/promocion.repository';
import { ItemDePromocionOrmEntity, PromocionOrmEntity } from './promocion.orm-entity';

@Injectable()
export class TypeOrmPromocionRepository implements PromocionRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(promocion: Promocion): Promise<void> {
    const fila = new PromocionOrmEntity();
    fila.id = promocion.id.toString();
    fila.tenantId = TenantContext.currentTenantId();
    fila.productoId = promocion.productoId?.toString() ?? null;
    fila.categoria = promocion.categoria;
    fila.nombre = promocion.nombre;
    fila.tipo = promocion.tipo;
    fila.cantidad = promocion.cantidad;
    fila.precio = promocion.precio?.pesos ?? null;
    fila.porcentaje = promocion.porcentaje;
    // Fecha local, no ISO en UTC: `toISOString` en Chile guarda el día anterior
    // para todo lo que se cargue después de las 21:00.
    fila.desde = promocion.desde === null ? null : promocion.desde.toLocaleDateString('en-CA');
    fila.hasta = promocion.hasta === null ? null : promocion.hasta.toLocaleDateString('en-CA');
    fila.activa = promocion.activa;
    await this.dataSource.transaction(async (manager) => {
      await manager.save(PromocionOrmEntity, fila);
      // Los items del combo se reescriben completos: son una lista corta y así
      // no hay que llevar la cuenta de cuál se agregó y cuál se sacó.
      await manager.delete(ItemDePromocionOrmEntity, { promocionId: fila.id });
      if (promocion.items.length > 0) {
        await manager.insert(
          ItemDePromocionOrmEntity,
          promocion.items.map((i) => ({
            id: UniqueEntityId.crear().toString(),
            promocionId: fila.id,
            productoId: i.productoId.toString(),
            cantidad: i.cantidad,
          })),
        );
      }
    });
  }

  /** Los items de varios combos, de una sola consulta. */
  private async itemsDe(ids: string[]): Promise<Map<string, ItemDePromocionOrmEntity[]>> {
    const porPromocion = new Map<string, ItemDePromocionOrmEntity[]>();
    if (ids.length === 0) return porPromocion;
    const filas = await this.dataSource.manager.find(ItemDePromocionOrmEntity, {
      where: ids.map((id) => ({ promocionId: id })),
    });
    for (const fila of filas) {
      const actuales = porPromocion.get(fila.promocionId);
      if (actuales) actuales.push(fila);
      else porPromocion.set(fila.promocionId, [fila]);
    }
    return porPromocion;
  }

  async buscarPorId(id: UniqueEntityId): Promise<Promocion | null> {
    const fila = await this.dataSource.manager.findOne(PromocionOrmEntity, {
      where: { id: id.toString(), tenantId: TenantContext.currentTenantId() },
    });
    if (fila === null) return null;
    return rehidratar(fila, (await this.itemsDe([fila.id])).get(fila.id) ?? []);
  }

  async borrar(id: UniqueEntityId): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      // Solo si es de este negocio: el id viene de la URL.
      const borradas = await manager.delete(PromocionOrmEntity, {
        id: id.toString(),
        tenantId: TenantContext.currentTenantId(),
      });
      if ((borradas.affected ?? 0) > 0) {
        await manager.delete(ItemDePromocionOrmEntity, { promocionId: id.toString() });
      }
    });
  }

  async listar(): Promise<Promocion[]> {
    const filas = await this.dataSource.manager.find(PromocionOrmEntity, {
      where: { tenantId: TenantContext.currentTenantId() },
    });
    const items = await this.itemsDe(filas.map((f) => f.id));
    return filas.map((f) => rehidratar(f, items.get(f.id) ?? []));
  }

  /**
   * TODAS las que corren hoy, incluidos los combos.
   *
   * Los combos no cuelgan de un producto, así que la búsqueda por producto no
   * los encuentra: para armarlos hay que mirar el carrito entero.
   */
  async vigentes(el: Date = new Date()): Promise<Promocion[]> {
    const filas = await this.dataSource.manager.find(PromocionOrmEntity, {
      where: { tenantId: TenantContext.currentTenantId(), activa: true },
    });
    const items = await this.itemsDe(filas.map((f) => f.id));
    return filas
      .map((f) => rehidratar(f, items.get(f.id) ?? []))
      .filter((p) => p.vigenteEl(el));
  }

  async vigentesDeProducto(productoId: UniqueEntityId): Promise<Promocion[]> {
    const filas = await this.dataSource.manager.find(PromocionOrmEntity, {
      where: {
        tenantId: TenantContext.currentTenantId(),
        productoId: productoId.toString(),
        activa: true,
      },
    });
    // La vigencia por fecha la decide el dominio: la regla de "vale todo el
    // último día" vive ahí y no puede tener una segunda versión en SQL.
    const ahora = new Date();
    return filas.map((f) => rehidratar(f, [])).filter((p) => p.vigenteEl(ahora));
  }
}

function rehidratar(fila: PromocionOrmEntity, items: ItemDePromocionOrmEntity[]): Promocion {
  return Promocion.desdePersistencia(
    {
      productoId: fila.productoId === null ? null : UniqueEntityId.desde(fila.productoId),
      categoria: fila.categoria ?? null,
      items: items.map((i) => ({
        productoId: UniqueEntityId.desde(i.productoId),
        cantidad: i.cantidad,
      })),
      nombre: fila.nombre,
      tipo: fila.tipo as TipoPromocion,
      cantidad: fila.cantidad,
      precio: fila.precio === null ? null : Money.desdePesos(fila.precio),
      porcentaje: fila.porcentaje,
      desde: fila.desde === null ? null : fechaDesde(fila.desde),
      hasta: fila.hasta === null ? null : fechaDesde(fila.hasta),
      activa: fila.activa,
    },
    UniqueEntityId.desde(fila.id),
  );
}

/** 'YYYY-MM-DD' sin pasar por UTC: `new Date('2026-08-07')` da el 6 en Chile. */
function fechaDesde(iso: string): Date {
  const [anio, mes, dia] = iso.slice(0, 10).split('-').map(Number);
  return new Date(anio, mes - 1, dia);
}
