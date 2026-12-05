import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import {
  CobroDeAdicionales,
  EstadoDelCobroDeAdicionales,
} from '../../../domain/entities/cobro-de-adicionales.entity';
import { CobroDeAdicionalesRepository } from '../../../domain/repositories/cobro-de-adicionales.repository';
import { CobroDeAdicionalesOrmEntity } from './cobro-de-adicionales.orm-entity';

@Injectable()
export class TypeOrmCobroDeAdicionalesRepository extends CobroDeAdicionalesRepository {
  constructor(
    @InjectRepository(CobroDeAdicionalesOrmEntity)
    private readonly repo: Repository<CobroDeAdicionalesOrmEntity>,
  ) {
    super();
  }

  async buscarDelPeriodo(periodoDesde: string): Promise<CobroDeAdicionales | null> {
    const fila = await this.repo.findOne({ where: { tenantId: TenantContext.currentTenantId(), periodoDesde } });
    return fila === null ? null : aDominio(fila);
  }

  async buscarPendiente(): Promise<CobroDeAdicionales | null> {
    const fila = await this.repo.findOne({
      where: { tenantId: TenantContext.currentTenantId(), estado: 'pendiente' },
      order: { periodoDesde: 'DESC' },
    });
    return fila === null ? null : aDominio(fila);
  }

  async guardar(cobro: CobroDeAdicionales): Promise<void> {
    await this.repo.save({
      id: cobro.id.toString(),
      tenantId: cobro.negocioId,
      periodoDesde: cobro.periodoDesde,
      monto: cobro.monto,
      referencia: cobro.referencia,
      estado: cobro.estado,
      intentos: cobro.intentos,
      ordenDePago: cobro.ordenDePago,
      ultimoIntentoEl: cobro.ultimoIntentoEl,
      creadoEl: cobro.creadoEl,
      actualizadoEl: cobro.actualizadoEl,
    });
  }
}

function aDominio(fila: CobroDeAdicionalesOrmEntity): CobroDeAdicionales {
  return CobroDeAdicionales.desdePersistencia(
    {
      negocioId: fila.tenantId,
      periodoDesde: fila.periodoDesde,
      monto: fila.monto,
      referencia: fila.referencia,
      estado: fila.estado as EstadoDelCobroDeAdicionales,
      intentos: fila.intentos,
      ordenDePago: fila.ordenDePago,
      ultimoIntentoEl: fila.ultimoIntentoEl,
      creadoEl: fila.creadoEl,
      actualizadoEl: fila.actualizadoEl,
    },
    UniqueEntityId.desde(fila.id),
  );
}
