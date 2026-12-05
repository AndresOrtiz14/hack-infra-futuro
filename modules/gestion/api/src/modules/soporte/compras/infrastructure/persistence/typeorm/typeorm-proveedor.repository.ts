import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { ProveedorRepository } from '../../../domain/repositories/proveedor.repository';
import { Proveedor } from '../../../domain/entities/proveedor.entity';
import { DatosContacto } from '../../../domain/value-objects/datos-contacto.vo';
import { Email } from '@shared/domain/value-objects/email.vo';
import { ProveedorTypeormEntity } from './proveedor.orm-entity';

@Injectable()
export class ProveedorTypeormRepository implements ProveedorRepository {
  constructor(
    @InjectRepository(ProveedorTypeormEntity)
    private readonly repo: Repository<ProveedorTypeormEntity>
  ) {}

  async guardar(proveedor: Proveedor): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    const entity = this.repo.create({
      id: proveedor.id.toString(),
      tenantId,
      nombre: proveedor.nombre,
      rut: proveedor.rut?.valor ?? null,
      telefono: proveedor.datosContacto?.telefono ?? null,
      email: proveedor.datosContacto?.email?.valor ?? null,
      notas: proveedor.datosContacto?.notas ?? null,
      activo: proveedor.activo,
    });
    await this.repo.save(entity);
  }

  async buscarPorId(id: UniqueEntityId): Promise<Proveedor | null> {
    const tenantId = TenantContext.currentTenantId();
    const entity = await this.repo.findOne({ where: { id: id.toString(), tenantId } });
    if (!entity) return null;
    return this.mapToDomain(entity);
  }

  async buscarPorRut(rut: Rut): Promise<Proveedor | null> {
    const tenantId = TenantContext.currentTenantId();
    const entity = await this.repo.findOne({ where: { rut: rut.valor, tenantId } });
    if (!entity) return null;
    return this.mapToDomain(entity);
  }

  async listarActivos(): Promise<Proveedor[]> {
    const tenantId = TenantContext.currentTenantId();
    const entities = await this.repo.find({ where: { tenantId, activo: true } });
    return entities.map(e => this.mapToDomain(e));
  }

  async listarTodos(): Promise<Proveedor[]> {
    const tenantId = TenantContext.currentTenantId();
    const entities = await this.repo.find({ where: { tenantId } });
    return entities.map(e => this.mapToDomain(e));
  }

  private mapToDomain(entity: ProveedorTypeormEntity): Proveedor {
    const rut = entity.rut ? Rut.crear(entity.rut) : null;
    const email = entity.email ? Email.crear(entity.email) : null;
    let datosContacto: DatosContacto | null = null;
    if (entity.telefono || email || entity.notas) {
      datosContacto = DatosContacto.crear({
        telefono: entity.telefono ?? '',
        email,
        notas: entity.notas ?? '',
      });
    }

    const proveedor = Proveedor.desdePersistencia({
      nombre: entity.nombre,
      rut,
      datosContacto,
      activo: entity.activo,
    }, UniqueEntityId.desde(entity.id));

    return proveedor;
  }
}
