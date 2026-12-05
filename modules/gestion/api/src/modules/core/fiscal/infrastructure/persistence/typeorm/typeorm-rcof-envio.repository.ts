import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, LessThanOrEqual } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { RcofEnvio, EstadoRcof } from '../../../domain/entities/rcof-envio.entity';
import { RcofEnvioRepository } from '../../../domain/repositories/rcof-envio.repository';
import { RcofEnvioOrmEntity } from './rcof-envio.orm-entity';

@Injectable()
export class TypeOrmRcofEnvioRepository implements RcofEnvioRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(envio: RcofEnvio): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    const fila = new RcofEnvioOrmEntity();
    fila.id = envio.id.toString();
    fila.tenantId = tenantId;
    fila.dia = envio.dia;
    fila.secuencia = envio.secuencia;
    fila.trackId = envio.trackId;
    fila.xml = envio.xml;
    fila.estado = envio.estado;
    fila.glosa = envio.glosa;
    fila.enviadoEn = envio.enviadoEn;
    fila.resueltoEn = envio.resueltoEn;
    await this.dataSource.manager.save(RcofEnvioOrmEntity, fila);
  }

  async delDia(dia: string): Promise<RcofEnvio[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.manager.find(RcofEnvioOrmEntity, {
      where: { tenantId, dia },
      order: { secuencia: 'ASC' },
    });
    return filas.map(desdeOrm);
  }

  async pendientesDeVeredicto(): Promise<RcofEnvio[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.manager.find(RcofEnvioOrmEntity, {
      where: { tenantId, estado: 'enviado' },
      order: { enviadoEn: 'ASC' },
    });
    return filas.map(desdeOrm);
  }

  async atascadosEnEnvio(limite: Date): Promise<RcofEnvio[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.manager.find(RcofEnvioOrmEntity, {
      where: { tenantId, estado: 'enviando', enviadoEn: LessThanOrEqual(limite) },
      order: { enviadoEn: 'ASC' },
    });
    return filas.map(desdeOrm);
  }
}

function desdeOrm(fila: RcofEnvioOrmEntity): RcofEnvio {
  return RcofEnvio.reconstituir(
    {
      // La columna `date` vuelve como string 'AAAA-MM-DD' con el driver de pg,
      // pero TypeORM la tipa laxo: se normaliza por si llega como Date.
      dia: typeof fila.dia === 'string' ? fila.dia : new Date(fila.dia).toISOString().slice(0, 10),
      secuencia: fila.secuencia,
      trackId: fila.trackId,
      xml: fila.xml,
      estado: fila.estado as EstadoRcof,
      glosa: fila.glosa,
      enviadoEn: fila.enviadoEn,
      resueltoEn: fila.resueltoEn,
    },
    UniqueEntityId.desde(fila.id),
  );
}
