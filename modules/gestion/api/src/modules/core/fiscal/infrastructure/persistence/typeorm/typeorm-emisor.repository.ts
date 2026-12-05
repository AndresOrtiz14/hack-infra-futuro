import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { EmisorFiscal } from '../../../domain/datos-dte-origen';
import { EmisorRepository } from '../../../domain/repositories/emisor.repository';
import { EmisorFiscalOrmEntity } from './emisor-fiscal.orm-entity';

/** Adapter TypeORM de `EmisorRepository`: un emisor por tenant. */
@Injectable()
export class TypeOrmEmisorRepository implements EmisorRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async buscar(): Promise<EmisorFiscal | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(EmisorFiscalOrmEntity, {
      where: { tenantId },
    });
    if (!fila) return null;
    return {
      rut: fila.rut,
      razonSocial: fila.razonSocial,
      giro: fila.giro,
      actividadEconomica: fila.actividadEconomica
        .split(',')
        .map((a) => parseInt(a.trim(), 10))
        .filter((n) => Number.isInteger(n)),
      direccionOrigen: fila.direccionOrigen,
      comunaOrigen: fila.comunaOrigen,
      fechaResolucion: fila.fechaResolucion,
      numeroResolucion: fila.numeroResolucion,
      codigoSucursalSii: null,
    };
  }

  async guardar(emisor: EmisorFiscal): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    // `save` con la PK presente hace upsert: el emisor es uno solo por tenant,
    // se edita, no se acumula historial.
    await this.dataSource.manager.save(EmisorFiscalOrmEntity, {
      tenantId,
      rut: emisor.rut,
      razonSocial: emisor.razonSocial,
      giro: emisor.giro,
      actividadEconomica: emisor.actividadEconomica.join(','),
      direccionOrigen: emisor.direccionOrigen,
      comunaOrigen: emisor.comunaOrigen,
      fechaResolucion: emisor.fechaResolucion,
      numeroResolucion: emisor.numeroResolucion,
      codigoSucursalSii: null,
    });
  }
}
