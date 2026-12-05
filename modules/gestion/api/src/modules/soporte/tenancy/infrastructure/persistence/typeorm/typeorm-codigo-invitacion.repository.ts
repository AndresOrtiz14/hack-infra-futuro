import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { CodigoInvitacion } from '../../../domain/entities/codigo-invitacion.entity';
import { CodigoInvitacionRepository } from '../../../domain/repositories/codigo-invitacion.repository';
import { CodigoInvitacionOrmEntity } from './codigo-invitacion.orm-entity';

/**
 * TODO FILTRA POR EL NEGOCIO DE LA SESIÓN. Antes el código se buscaba solo por
 * su texto, en toda la base, y un usuario con Configuración en cualquier
 * negocio desactivaba o gastaba los códigos de otro.
 */
@Injectable()
export class TypeOrmCodigoInvitacionRepository implements CodigoInvitacionRepository {
  constructor(
    @InjectRepository(CodigoInvitacionOrmEntity)
    private readonly repo: Repository<CodigoInvitacionOrmEntity>,
  ) {}

  async guardar(codigo: CodigoInvitacion): Promise<void> {
    const ormEntity = this.repo.create({
      id: codigo.id.toString(),
      tenantId: TenantContext.currentTenantId(),
      codigo: codigo.codigo,
      usosMaximos: codigo.usosMaximos,
      usos: codigo.usos,
      venceEl: codigo.venceEl,
      activo: codigo.activo,
    });
    await this.repo.save(ormEntity);
  }

  async buscarPorCodigo(codigo: string): Promise<CodigoInvitacion | null> {
    const entity = await this.repo.findOne({ where: { codigo, tenantId: TenantContext.currentTenantId() } });
    if (!entity) return null;
    return CodigoInvitacion.desdePersistencia(
      {
        codigo: entity.codigo,
        usosMaximos: entity.usosMaximos,
        usos: entity.usos,
        venceEl: entity.venceEl,
        activo: entity.activo,
      },
      UniqueEntityId.desde(entity.id),
    );
  }

  /**
   * El canje es UN solo UPDATE condicional (auditoría 24-08, P5): las mismas
   * condiciones que valida `CodigoInvitacion.canjear`, pero evaluadas por la
   * base sobre la fila viva, no sobre la copia que se leyó antes. Dos canjes
   * del último uso en el mismo instante se serializan solos: el segundo ya no
   * cumple `usos < usos_maximos`, no afecta filas, y pierde. Mismo patrón que
   * el claim del outbox (`procesar-outbox-pendiente.use-case.ts`).
   */
  async consumirUso(codigo: string, hoy: Date): Promise<{ usosRestantes: number } | null> {
    const resultado = await this.repo
      .createQueryBuilder()
      .update()
      .set({ usos: () => 'usos + 1' })
      .where('codigo = :codigo', { codigo })
      .andWhere('tenant_id = :tenantId', { tenantId: TenantContext.currentTenantId() })
      .andWhere('activo = true')
      .andWhere('(vence_el IS NULL OR vence_el >= :hoy)', { hoy })
      .andWhere('usos < usos_maximos')
      .returning('usos, usos_maximos')
      .execute();
    const fila = (resultado.raw as Array<{ usos: number; usos_maximos: number }>)[0];
    if (fila === undefined) {
      return null;
    }
    return { usosRestantes: fila.usos_maximos - fila.usos };
  }
}
