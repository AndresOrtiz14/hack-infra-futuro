import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import {
  EnvioAlReceptor,
  EnvioAlReceptorRepository,
  EstadoDelEnvioAlReceptor,
} from '../../../domain/repositories/envio-al-receptor.repository';
import { EnvioAlReceptorOrmEntity } from './envio-al-receptor.orm-entity';

@Injectable()
export class TypeOrmEnvioAlReceptorRepository implements EnvioAlReceptorRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async reclamar(dteId: string, documentoOrigenId: string, ahora: Date): Promise<boolean> {
    // El único (tenant, documento) decide: si ya estaba, no se inserta nada y
    // no es error. Así el segundo reparto del mismo evento no manda otro correo.
    const resultado = await this.dataSource.manager
      .createQueryBuilder()
      .insert()
      .into(EnvioAlReceptorOrmEntity)
      .values({
        id: randomUUID(),
        tenantId: TenantContext.currentTenantId(),
        dteId,
        documentoOrigenId,
        estado: 'pendiente',
        correo: null,
        intentos: 0,
        motivo: null,
        enviadoEn: null,
        actualizadoEn: ahora,
      })
      .orIgnore()
      .returning(['id'])
      .execute();
    return ((resultado.raw as unknown[] | undefined) ?? []).length > 0;
  }

  async anotar(envio: EnvioAlReceptor): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.query(
      `INSERT INTO fiscal_envios_al_receptor
         (id, tenant_id, dte_id, documento_origen_id, estado, correo, intentos, motivo, enviado_en, actualizado_en)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (tenant_id, dte_id) DO UPDATE SET
         estado = EXCLUDED.estado,
         correo = EXCLUDED.correo,
         intentos = EXCLUDED.intentos,
         motivo = EXCLUDED.motivo,
         enviado_en = COALESCE(EXCLUDED.enviado_en, fiscal_envios_al_receptor.enviado_en),
         actualizado_en = EXCLUDED.actualizado_en`,
      [
        randomUUID(),
        tenantId,
        envio.dteId,
        envio.documentoOrigenId,
        envio.estado,
        envio.correo,
        envio.intentos,
        envio.motivo,
        envio.enviadoEn,
        envio.actualizadoEn,
      ],
    );
  }

  async contarReenvio(dteId: string, dia: string, tope: number): Promise<boolean> {
    // Un solo UPDATE condicionado: el día nuevo arranca la cuenta en 1, y el
    // mismo día suma solo si no llegó al tope. Dos clics a la vez se ordenan
    // en la fila y el que pasa el tope no actualiza nada.
    const filas: unknown[] = await this.dataSource.query(
      `UPDATE fiscal_envios_al_receptor
          SET reenvios_del_dia = CASE WHEN dia_de_los_reenvios = $3::date THEN reenvios_del_dia + 1 ELSE 1 END,
              dia_de_los_reenvios = $3::date
        WHERE tenant_id = $1 AND dte_id = $2
          AND (dia_de_los_reenvios IS DISTINCT FROM $3::date OR reenvios_del_dia < $4)
       RETURNING id`,
      [TenantContext.currentTenantId(), dteId, dia, tope],
    );
    // El driver devuelve [filas, cuántas] en un UPDATE ... RETURNING.
    const devueltas = Array.isArray(filas[0]) ? (filas[0] as unknown[]) : filas;
    return devueltas.length > 0;
  }

  async delDocumento(dteId: string): Promise<EnvioAlReceptor | null> {
    const fila = await this.dataSource.manager.findOne(EnvioAlReceptorOrmEntity, {
      where: { tenantId: TenantContext.currentTenantId(), dteId },
    });
    if (!fila) return null;
    return {
      dteId: fila.dteId,
      documentoOrigenId: fila.documentoOrigenId,
      estado: fila.estado as EstadoDelEnvioAlReceptor,
      correo: fila.correo,
      intentos: fila.intentos,
      motivo: fila.motivo,
      enviadoEn: fila.enviadoEn,
      actualizadoEn: fila.actualizadoEn,
    };
  }
}
