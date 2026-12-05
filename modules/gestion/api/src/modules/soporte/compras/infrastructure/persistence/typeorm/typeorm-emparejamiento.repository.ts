import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import {
  EmparejamientoRecordado,
  EmparejamientoRepository,
} from '../../../domain/repositories/emparejamiento.repository';
import { EmparejamientoTypeormEntity } from './emparejamiento.orm-entity';

@Injectable()
export class EmparejamientoTypeormRepository implements EmparejamientoRepository {
  constructor(
    @InjectRepository(EmparejamientoTypeormEntity)
    private readonly repo: Repository<EmparejamientoTypeormEntity>,
  ) {}

  /**
   * UPSERT y no insert. La segunda factura con el mismo texto tiene que PISAR
   * la elección anterior, no reventar: el comerciante cambió de opinión, o el
   * producto se desdobló, y la última vez que lo emparejó a mano es la que
   * vale. Un insert a secas rompería la carga de la factura por querer
   * recordar algo, que sería el peor cambio posible.
   */
  async recordar(
    proveedorId: UniqueEntityId,
    textoNormalizado: string,
    productoId: UniqueEntityId,
    enBultos?: boolean,
    presentacionId?: string | null,
  ): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.repo
      .createQueryBuilder()
      .insert()
      .into(EmparejamientoTypeormEntity)
      .values({
        id: UniqueEntityId.crear().toString(),
        tenantId,
        proveedorId: proveedorId.toString(),
        textoNormalizado,
        productoId: productoId.toString(),
        enBultos: enBultos ?? null,
        presentacionId: presentacionId ?? null,
        actualizadoEl: new Date(),
      })
      .orUpdate(['producto_id', 'en_bultos', 'presentacion_id', 'actualizado_el'], [
        'tenant_id',
        'proveedor_id',
        'texto_normalizado',
      ])
      .execute();
  }

  async listarPorProveedor(proveedorId: UniqueEntityId): Promise<EmparejamientoRecordado[]> {
    const filas = await this.repo.find({
      where: {
        // El tenant se pide explícito y no se confía en el subscriber: cuando
        // el tenant es el por defecto, el subscriber no asigna nada.
        tenantId: TenantContext.currentTenantId(),
        proveedorId: proveedorId.toString(),
      },
    });
    return filas.map((f) => ({
      textoNormalizado: f.textoNormalizado,
      productoId: f.productoId,
      enBultos: f.enBultos ?? null,
      // Solo cuando se recuerda una caja: la respuesta de siempre no cambia.
      ...(f.presentacionId ? { presentacionId: f.presentacionId } : {}),
    }));
  }
}
