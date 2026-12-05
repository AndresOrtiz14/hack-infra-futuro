import { Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { ClienteRepository } from '../../../domain/repositories/cliente.repository';
import { Cliente, NOMBRE_CONSUMIDOR_FINAL } from '../../../domain/entities/cliente.entity';
import { DatosContacto } from '../../../domain/value-objects/datos-contacto.vo';
import { ClienteTypeOrmEntity } from './cliente.orm-entity';
import { Email } from '@shared/domain/value-objects/email.vo';

@Injectable()
export class ClienteTypeOrmRepository implements ClienteRepository {
  constructor(
    @InjectRepository(ClienteTypeOrmEntity)
    private readonly repo: Repository<ClienteTypeOrmEntity>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  private get tenantId(): string {
    return TenantContext.currentTenantId();
  }

  async guardar(cliente: Cliente): Promise<void> {
    const entity = this.repo.create({
      id: cliente.id.toString(),
      tenantId: this.tenantId,
      nombre: cliente.nombre,
      rut: cliente.rut?.valor ?? null,
      razonSocial: cliente.razonSocial,
      giro: cliente.giro,
      direccion: cliente.direccion,
      comuna: cliente.comuna,
      ciudad: cliente.ciudad,
      email: cliente.datosContacto.email?.valor ?? null,
      telefono: cliente.datosContacto.telefono ?? null,
      correoIntercambio: cliente.correoIntercambio?.valor ?? null,
      direccionContacto: cliente.datosContacto.direccion ?? null,
      esConsumidorFinal: cliente.esConsumidorFinal,
      activo: cliente.activo,
      notas: cliente.notas,
      topeFiado: cliente.topeFiado,
    });

    // La fila y su evento juntos: si `cliente.creado` se pierde, la cuenta
    // corriente del cliente nunca se abre y desde ahí toda venta suya falla en
    // silencio para siempre.
    await this.dataSource.transaction(async (manager) => {
      await manager.save(ClienteTypeOrmEntity, entity);
      await encolarEnOutbox(manager, this.tenantId, cliente.id.toString(), cliente.domainEvents);
    });
  }

  async buscarPorId(id: UniqueEntityId): Promise<Cliente | null> {
    const entity = await this.repo.findOneBy({ id: id.toString(), tenantId: this.tenantId });
    if (!entity) return null;
    return this.toDomain(entity);
  }

  async listar(): Promise<Cliente[]> {
    const entities = await this.repo.findBy({ tenantId: this.tenantId });
    return entities.map(e => this.toDomain(e));
  }

  async buscarPorRut(rut: Rut): Promise<Cliente | null> {
    const entity = await this.repo.findOneBy({ rut: rut.valor, tenantId: this.tenantId });
    if (!entity) return null;
    return this.toDomain(entity);
  }

  async buscarConsumidorFinal(): Promise<Cliente | null> {
    const entity = await this.repo.findOneBy({ 
      nombre: NOMBRE_CONSUMIDOR_FINAL, 
      esConsumidorFinal: true,
      tenantId: this.tenantId 
    });
    if (!entity) return null;
    return this.toDomain(entity);
  }

  async existeRut(rut: Rut): Promise<boolean> {
    const count = await this.repo.countBy({ rut: rut.valor, tenantId: this.tenantId });
    return count > 0;
  }

  private toDomain(entity: ClienteTypeOrmEntity): Cliente {
    return Cliente.desdePersistencia(
      {
        nombre: entity.nombre,
        rut: entity.rut ? Rut.crear(entity.rut) : null,
        datosContacto: DatosContacto.crear({
          email: entity.email ? Email.crear(entity.email) : null,
          telefono: entity.telefono ?? null,
          direccion: entity.direccionContacto ?? null,
        }),
        esConsumidorFinal: entity.esConsumidorFinal,
        activo: entity.activo,
        notas: entity.notas,
        razonSocial: entity.razonSocial,
        giro: entity.giro,
        direccion: entity.direccion,
        comuna: entity.comuna,
        ciudad: entity.ciudad,
        topeFiado: entity.topeFiado ?? null,
        correoIntercambio: entity.correoIntercambio ? Email.crear(entity.correoIntercambio) : null,
      },
      UniqueEntityId.desde(entity.id),
    );
  }
}
