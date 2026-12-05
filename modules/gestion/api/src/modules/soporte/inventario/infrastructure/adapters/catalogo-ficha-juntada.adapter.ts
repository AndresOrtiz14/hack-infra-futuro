import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { FichaJuntadaPort } from '../../application/ports/ficha-juntada.port';
import { fichasBase } from '../persistence/typeorm/fichas-juntadas.store';

/** Cumple `FichaJuntadaPort` con la marca que deja el catálogo al juntar (ver `fichas-juntadas.store.ts`). */
@Injectable()
export class CatalogoFichaJuntadaAdapter implements FichaJuntadaPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async aLaBase(productoId: string): Promise<{ productoId: string; factor: number } | null> {
    const bases = await fichasBase(this.dataSource.manager, TenantContext.currentTenantId(), [productoId]);
    return bases.get(productoId) ?? null;
  }
}
