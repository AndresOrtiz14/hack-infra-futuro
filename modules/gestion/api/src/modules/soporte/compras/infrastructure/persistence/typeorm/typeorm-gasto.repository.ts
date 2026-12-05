import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { Between, DataSource, FindOptionsWhere, IsNull, LessThanOrEqual, MoreThanOrEqual, Repository } from 'typeorm';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { Money } from '@shared/domain/value-objects/money.vo';
import { GastoRepository, PeriodoDeGastos } from '../../../domain/repositories/gasto.repository';
import { Gasto } from '../../../domain/entities/gasto.entity';
import { EstadoGasto } from '../../../domain/value-objects/estado-gasto.vo';
import { MedioPago } from '../../../domain/value-objects/medio-pago.vo';
import { GastoTypeormEntity } from './gasto.orm-entity';

@Injectable()
export class GastoTypeormRepository implements GastoRepository {
  constructor(
    @InjectRepository(GastoTypeormEntity)
    private readonly repo: Repository<GastoTypeormEntity>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async guardar(gasto: Gasto): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    const entity = this.repo.create({
      id: gasto.id.toString(),
      tenantId,
      proveedorId: null, // Gasto no tiene proveedor
      categoriaId: gasto.categoriaId.toString(),
      descripcion: gasto.descripcion,
      fecha: gasto.fecha,
      montoTotal: gasto.monto.pesos,
      estado: gasto.estado.codigo,
      cuentaId: gasto.cuentaId.toString(),
      medioPago: gasto.medioPago.codigo,
      // Del agregado y no del contexto: anular el gasto desde otro local no
      // puede cambiarle el local.
      sucursalId: gasto.sucursalId,
      // También del agregado: anularlo no lo vuelve de quien lo anuló.
      registradoPor: gasto.registradoPor,
      ivaFactura: gasto.ivaDeLaFactura?.pesos ?? null,
    });
    // La fila Y su evento en la MISMA transacción, como ya hacen ventas,
    // tesorería e inventario. Guardar a secas y publicar aparte es lo que hacía
    // que un gasto quedara registrado y la caja nunca perdiera la plata: al
    // cierre parecía que sobraba y la sospecha caía sobre el cajero.
    await this.dataSource.transaction(async (manager) => {
      await manager.save(GastoTypeormEntity, entity);
      await encolarEnOutbox(manager, tenantId, gasto.id.toString(), gasto.domainEvents);
    });
  }

  async buscarPorId(id: UniqueEntityId): Promise<Gasto | null> {
    const tenantId = TenantContext.currentTenantId();
    const entity = await this.repo.findOne({ where: { id: id.toString(), tenantId } });
    if (!entity) return null;
    return this.mapToDomain(entity);
  }

  async listarPorCategoria(categoriaId: UniqueEntityId): Promise<Gasto[]> {
    const tenantId = TenantContext.currentTenantId();
    const entities = await this.repo.find({
      where: this.queSeVe({ categoriaId: categoriaId.toString(), tenantId }),
    });
    return entities.map(e => this.mapToDomain(e));
  }

  async listarTodos(periodo: PeriodoDeGastos = {}): Promise<Gasto[]> {
    const tenantId = TenantContext.currentTenantId();
    // La columna es `date`: se compara contra el texto del día, sin horas ni zonas.
    const { desde, hasta } = periodo;
    const fecha =
      desde && hasta ? Between(desde, hasta) : desde ? MoreThanOrEqual(desde) : hasta ? LessThanOrEqual(hasta) : undefined;
    const entities = await this.repo.find({
      where: this.queSeVe({ tenantId, ...(fecha ? { fecha: fecha as unknown as Date } : {}) }),
      order: { fecha: 'DESC' },
    });
    return entities.map(e => this.mapToDomain(e));
  }

  /**
   * Parado en un local se ven SUS gastos y los generales del negocio (la
   * pantalla los muestra aparte); los de otro local no. En "Todos los
   * locales", todos. Es el mismo criterio que las cuentas: las del local más
   * las del negocio.
   */
  private queSeVe(
    where: FindOptionsWhere<GastoTypeormEntity>,
  ): FindOptionsWhere<GastoTypeormEntity> | FindOptionsWhere<GastoTypeormEntity>[] {
    const local = SucursalContext.filtro();
    if (local === null) return where;
    return [
      { ...where, sucursalId: local },
      { ...where, sucursalId: IsNull() },
    ];
  }

  private mapToDomain(entity: GastoTypeormEntity): Gasto {
    return Gasto.desdePersistencia({
      categoriaId: UniqueEntityId.desde(entity.categoriaId),
      descripcion: entity.descripcion,
      fecha: entity.fecha,
      monto: Money.desdePesos(entity.montoTotal),
      estado: EstadoGasto.desdeCodigo(entity.estado as any),
      cuentaId: UniqueEntityId.desde(entity.cuentaId!),
      medioPago: MedioPago.desdeCodigo(entity.medioPago as any),
      sucursalId: entity.sucursalId,
      registradoPor: entity.registradoPor ?? null,
      ivaDeLaFactura: entity.ivaFactura == null ? null : Money.desdePesos(entity.ivaFactura),
    }, UniqueEntityId.desde(entity.id));
  }
}
