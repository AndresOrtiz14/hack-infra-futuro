import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { Sucursal } from '../../../domain/entities/sucursal.entity';
import { SucursalRepository } from '../../../domain/repositories/sucursal.repository';
import { SucursalOrmEntity } from './sucursal.orm-entity';

/** Adapter TypeORM de `SucursalRepository`. Todo filtra por el tenant activo. */
@Injectable()
export class TypeOrmSucursalRepository implements SucursalRepository {
  constructor(
    @InjectRepository(SucursalOrmEntity) private readonly repo: Repository<SucursalOrmEntity>,
  ) {}

  private get tenantId(): string {
    return TenantContext.currentTenantId();
  }

  async guardar(sucursal: Sucursal, tenantId?: string): Promise<void> {
    const duenio = tenantId ?? this.tenantId;
    const fila = this.repo.create({
      id: sucursal.id.toString(),
      tenantId: duenio,
      nombre: sucursal.nombre,
      codigoSii: sucursal.codigoSii,
      direccion: sucursal.direccion,
      comuna: sucursal.comuna,
      esCasaMatriz: sucursal.esCasaMatriz,
      activa: sucursal.activa,
      horaDeCierre: sucursal.horaDeCierre,
    });
    // EL LOCAL NACE ENTERO O NO NACE (P6, auditoría 24-08): `sucursal.abierta`
    // es lo que le siembra la caja de efectivo y las fichas de stock, y hasta
    // acá solo viajaba por el camino rápido — un hipo de la base al publicarlo
    // dejaba el local existiendo SIN caja: el sábado cobran ahí y la plata no
    // tiene dónde entrar. El evento va en la MISMA transacción que la fila
    // (mismo patrón que los otros quince repositorios), y ANTES del INSERT para
    // que el test de rollback pueda probar que caen los dos juntos.
    await this.repo.manager.transaction(async (manager) => {
      await encolarEnOutbox(manager, duenio, sucursal.id.toString(), sucursal.domainEvents);
      await manager.save(fila);
    });
  }

  async buscarPorId(id: UniqueEntityId): Promise<Sucursal | null> {
    const fila = await this.repo.findOne({ where: { id: id.toString(), tenantId: this.tenantId } });
    return fila ? aDominio(fila) : null;
  }

  async listar(): Promise<Sucursal[]> {
    // La casa matriz primero, el resto por nombre: es el orden en que el dueño
    // piensa sus locales.
    const filas = await this.repo.find({
      where: { tenantId: this.tenantId },
      order: { esCasaMatriz: 'DESC', nombre: 'ASC' },
    });
    return filas.map(aDominio);
  }

  async listarActivas(): Promise<Sucursal[]> {
    const filas = await this.repo.find({
      where: { tenantId: this.tenantId, activa: true },
      order: { esCasaMatriz: 'DESC', nombre: 'ASC' },
    });
    return filas.map(aDominio);
  }

  async buscarCasaMatriz(): Promise<Sucursal | null> {
    const fila = await this.repo.findOne({ where: { tenantId: this.tenantId, esCasaMatriz: true } });
    return fila ? aDominio(fila) : null;
  }

  async contarActivas(): Promise<number> {
    return this.repo.count({ where: { tenantId: this.tenantId, activa: true } });
  }

  async contarActivasDe(tenantId: string): Promise<number> {
    return this.repo.count({ where: { tenantId, activa: true } });
  }
}

function aDominio(fila: SucursalOrmEntity): Sucursal {
  return Sucursal.desdePersistencia(
    {
      nombre: fila.nombre,
      codigoSii: fila.codigoSii,
      direccion: fila.direccion,
      comuna: fila.comuna ?? null,
      esCasaMatriz: fila.esCasaMatriz,
      activa: fila.activa,
      horaDeCierre: fila.horaDeCierre ?? null,
    },
    UniqueEntityId.desde(fila.id),
  );
}
