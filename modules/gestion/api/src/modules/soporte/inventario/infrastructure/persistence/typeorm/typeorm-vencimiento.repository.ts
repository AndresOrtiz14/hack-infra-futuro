import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import {
  EstadoVencimiento,
  Vencimiento,
} from '../../../domain/entities/vencimiento.entity';
import { VencimientoRepository } from '../../../domain/repositories/vencimiento.repository';
import { VencimientoOrmEntity } from './vencimiento.orm-entity';
import { StockProductoOrmEntity } from './stock-producto.orm-entity';
import { enRiesgoPorLote } from '../../../domain/lotes-en-riesgo';

@Injectable()
export class TypeOrmVencimientoRepository implements VencimientoRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(vencimiento: Vencimiento): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    const existente = await this.dataSource.manager.findOne(VencimientoOrmEntity, {
      where: { id: vencimiento.id.toString(), tenantId },
      select: { id: true, sucursalId: true },
    });
    const fila = new VencimientoOrmEntity();
    fila.id = vencimiento.id.toString();
    fila.tenantId = tenantId;
    // El local se fija al anotarlo y no se toca más: la mercadería que vence
    // está en UNA heladera, y moverla de local sería otro lote.
    fila.sucursalId =
      existente?.sucursalId ?? SucursalContext.paraEscribir('anotar un vencimiento');
    fila.productoId = vencimiento.productoId.toString();
    fila.cantidad = String(vencimiento.cantidad);
    // Solo la fecha, sin hora ni zona: un envase dice el día. Con timestamp,
    // "vence el 7" se guardaba como el 6 a las 21 en Chile y el aviso salía un
    // día antes de lo que dice el producto.
    fila.fecha = vencimiento.fecha.toLocaleDateString('en-CA');
    fila.estado = vencimiento.estado;
    fila.anotadoEn = vencimiento.anotadoEn;
    fila.cerradoEn = vencimiento.cerradoEn;
    await this.dataSource.manager.save(VencimientoOrmEntity, fila);
  }

  async buscarPorId(id: UniqueEntityId): Promise<Vencimiento | null> {
    const fila = await this.dataSource.manager.findOne(VencimientoOrmEntity, {
      where: { id: id.toString(), tenantId: TenantContext.currentTenantId() },
    });
    return fila === null ? null : rehidratar(fila);
  }

  async listarVigentes(): Promise<Vencimiento[]> {
    const local = SucursalContext.filtro();
    const filas = await this.dataSource.manager.find(VencimientoOrmEntity, {
      where: {
        tenantId: TenantContext.currentTenantId(),
        estado: 'vigente',
        ...(local !== null ? { sucursalId: local } : {}),
      },
      // Lo que vence primero, primero: es el orden en que hay que actuar.
      order: { fecha: 'ASC' },
    });
    return filas.map(rehidratar);
  }

  async enRiesgo(id: UniqueEntityId): Promise<number> {
    const tenantId = TenantContext.currentTenantId();
    const lote = await this.dataSource.manager.findOne(VencimientoOrmEntity, {
      where: { id: id.toString(), tenantId },
    });
    if (lote === null) return 0;
    const hermanos = await this.dataSource.manager.find(VencimientoOrmEntity, {
      where: { tenantId, productoId: lote.productoId, sucursalId: lote.sucursalId, estado: 'vigente' },
    });
    // El lote mismo va aunque ya no esté vigente: así la cuenta no cambia si se
    // pregunta justo mientras se cierra.
    const lotes = hermanos.some((h) => h.id === lote.id) ? hermanos : [...hermanos, lote];
    const ficha = await this.dataSource.manager.findOne(StockProductoOrmEntity, {
      where: { tenantId, productoId: lote.productoId, sucursalId: lote.sucursalId },
    });
    const reparto = enRiesgoPorLote(
      lotes.map((l) => ({ id: l.id, fecha: l.fecha, cantidad: Number(l.cantidad), anotadoEn: l.anotadoEn })),
      Number(ficha?.saldoActual ?? 0),
    );
    return reparto.get(lote.id) ?? 0;
  }
}

function rehidratar(fila: VencimientoOrmEntity): Vencimiento {
  return Vencimiento.desdePersistencia(
    {
      productoId: UniqueEntityId.desde(fila.productoId),
      // `numeric` vuelve como string del driver.
      cantidad: Number(fila.cantidad),
      // La columna es `date` y vuelve como 'YYYY-MM-DD'. Se arma con el
      // constructor de partes y no con `new Date('YYYY-MM-DD')`, que interpreta
      // UTC y en Chile devuelve el día anterior.
      fecha: fechaDesde(fila.fecha),
      estado: fila.estado as EstadoVencimiento,
      anotadoEn: fila.anotadoEn,
      cerradoEn: fila.cerradoEn,
    },
    UniqueEntityId.desde(fila.id),
  );
}

function fechaDesde(iso: string): Date {
  const [anio, mes, dia] = iso.slice(0, 10).split('-').map(Number);
  return new Date(anio, mes - 1, dia);
}
