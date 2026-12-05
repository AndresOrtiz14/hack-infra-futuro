import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, In } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { DestinoDelAbono, Encargo, EstadoEncargo } from '../../../domain/entities/encargo.entity';
import { EncargoRepository } from '../../../domain/repositories/encargo.repository';
import { EncargoOrmEntity } from './encargo.orm-entity';

@Injectable()
export class TypeOrmEncargoRepository implements EncargoRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(encargo: Encargo): Promise<void> {
    await this.guardarCon(this.dataSource.manager, encargo);
  }

  /** Con la fila tomada (`FOR UPDATE`) de punta a punta: el otro abono espera. */
  async actualizarBajoCandado<T>(
    id: UniqueEntityId,
    cambio: (encargo: Encargo) => T,
  ): Promise<{ encargo: Encargo; resultado: T } | null> {
    return this.dataSource.transaction(async (manager) => {
      const fila = await manager.findOne(EncargoOrmEntity, {
        where: { id: id.toString(), tenantId: TenantContext.currentTenantId() },
        lock: { mode: 'pessimistic_write' },
      });
      if (fila === null) return null;
      const encargo = rehidratar(fila);
      const resultado = cambio(encargo);
      await this.guardarCon(manager, encargo);
      return { encargo, resultado };
    });
  }

  private async guardarCon(manager: EntityManager, encargo: Encargo): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    const existente = await manager.findOne(EncargoOrmEntity, {
      where: { id: encargo.id.toString(), tenantId },
      select: { id: true, sucursalId: true },
    });
    const fila = new EncargoOrmEntity();
    fila.id = encargo.id.toString();
    fila.tenantId = tenantId;
    // El local se fija al tomarlo: la torta se retira donde se encargó.
    fila.sucursalId = existente?.sucursalId ?? SucursalContext.paraEscribir('tomar el encargo');
    fila.clienteId = encargo.clienteId.toString();
    // Fecha local: `toISOString` en Chile guarda el día anterior después de las 21:00.
    fila.fechaRetiro = encargo.fechaRetiro.toLocaleDateString('en-CA');
    fila.items = encargo.items.map((i) => ({
      productoId: i.productoId?.toString() ?? null,
      descripcion: i.descripcion,
      cantidad: i.cantidad,
      precioUnitario: i.precioUnitario.pesos,
    }));
    fila.senia = encargo.senia.pesos;
    fila.estado = encargo.estado;
    fila.notas = encargo.notas;
    fila.documentoId = encargo.documentoId?.toString() ?? null;
    fila.clavesDeAbono = [...encargo.clavesDeAbono];
    fila.abonoPorMedio = { ...encargo.abonoPorMedio };
    fila.entregandoDesde = encargo.entregandoDesde;
    fila.abonoAlAnular = encargo.abonoAlAnular;
    fila.intentoDelRetiro = encargo.intentoDelRetiro;
    await manager.save(EncargoOrmEntity, fila);
  }

  async buscarPorId(id: UniqueEntityId): Promise<Encargo | null> {
    const fila = await this.dataSource.manager.findOne(EncargoOrmEntity, {
      where: { id: id.toString(), tenantId: TenantContext.currentTenantId() },
    });
    return fila === null ? null : rehidratar(fila);
  }

  async listarAbiertos(): Promise<Encargo[]> {
    const local = SucursalContext.filtro();
    const filas = await this.dataSource.manager.find(EncargoOrmEntity, {
      where: {
        tenantId: TenantContext.currentTenantId(),
        estado: In(['pendiente', 'listo']),
        ...(local !== null ? { sucursalId: local } : {}),
      },
      // El más cercano primero: es el orden en que hay que trabajarlos.
      order: { fechaRetiro: 'ASC' },
    });
    return filas.map(rehidratar);
  }
}

function rehidratar(fila: EncargoOrmEntity): Encargo {
  return Encargo.desdePersistencia(
    {
      clienteId: UniqueEntityId.desde(fila.clienteId),
      // Con el constructor de partes y no `new Date('YYYY-MM-DD')`, que
      // interpreta UTC y en Chile devuelve el día anterior.
      fechaRetiro: fechaDesde(fila.fechaRetiro),
      items: (fila.items ?? []).map((i) => ({
        productoId: i.productoId === null ? null : UniqueEntityId.desde(i.productoId),
        descripcion: i.descripcion,
        cantidad: Number(i.cantidad),
        precioUnitario: Money.desdePesos(i.precioUnitario),
      })),
      senia: Money.desdePesos(fila.senia),
      estado: fila.estado as EstadoEncargo,
      notas: fila.notas,
      documentoId: fila.documentoId === null ? null : UniqueEntityId.desde(fila.documentoId),
      clavesDeAbono: fila.clavesDeAbono ?? [],
      abonoPorMedio: fila.abonoPorMedio ?? {},
      sucursalId: fila.sucursalId,
      entregandoDesde: fila.entregandoDesde ?? null,
      abonoAlAnular: (fila.abonoAlAnular as DestinoDelAbono | null) ?? null,
      intentoDelRetiro: fila.intentoDelRetiro ?? null,
    },
    UniqueEntityId.desde(fila.id),
  );
}

function fechaDesde(iso: string): Date {
  const [anio, mes, dia] = iso.slice(0, 10).split('-').map(Number);
  return new Date(anio, mes - 1, dia);
}
