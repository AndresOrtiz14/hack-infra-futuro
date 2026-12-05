import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { cifrar, descifrar } from '@shared/infrastructure/crypto/cofre';
import { FotoDeVoucherPort } from '../../../application/ports/foto-de-voucher.port';

/**
 * La foto del voucher, cifrada en reposo con el cofre de la bóveda de firma
 * (C3-RN2). Tabla `tesoreria_vouchers`, una fila por cierre; SQL directo
 * porque es un blob con tres columnas y no un agregado.
 */
@Injectable()
export class TypeOrmFotoDeVoucherAdapter implements FotoDeVoucherPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(cierreId: string, jpeg: Buffer): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.query(
      `INSERT INTO tesoreria_vouchers (cierre_id, tenant_id, foto_cifrada, bytes, usuario_id, subido_en)
       VALUES ($1, $2, $3, $4, $5, now())
       ON CONFLICT (cierre_id) DO UPDATE
         SET foto_cifrada = EXCLUDED.foto_cifrada,
             bytes = EXCLUDED.bytes,
             usuario_id = EXCLUDED.usuario_id,
             subido_en = now()`,
      [cierreId, tenantId, cifrar(jpeg), jpeg.length, UsuarioContext.actual()],
    );
  }

  async obtener(cierreId: string): Promise<Buffer | null> {
    const tenantId = TenantContext.currentTenantId();
    const filas: Array<{ foto_cifrada: Buffer }> = await this.dataSource.query(
      `SELECT foto_cifrada FROM tesoreria_vouchers WHERE cierre_id = $1 AND tenant_id = $2`,
      [cierreId, tenantId],
    );
    if (filas.length === 0) return null;
    return descifrar(filas[0].foto_cifrada);
  }

  async tieneFoto(cierreId: string): Promise<boolean> {
    const tenantId = TenantContext.currentTenantId();
    const filas: Array<{ uno: number }> = await this.dataSource.query(
      `SELECT 1 AS uno FROM tesoreria_vouchers WHERE cierre_id = $1 AND tenant_id = $2`,
      [cierreId, tenantId],
    );
    return filas.length > 0;
  }
}
