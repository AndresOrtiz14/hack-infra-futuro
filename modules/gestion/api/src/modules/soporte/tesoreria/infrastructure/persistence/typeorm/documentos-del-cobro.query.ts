import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { DocumentosDelCobroPort } from '../../../application/ports/documentos-del-cobro.port';

/** Un uuid escrito como tal: lo demás no es un id de venta, y castearlo daría un 500. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Cumple `DocumentosDelCobroPort` leyendo `comprobantes_venta` y `notas_debito`,
 * igual que el arqueo y `VentaDevueltaQuery` leen las ventas: una consulta de
 * lectura, sin cruzar módulos por la aplicación.
 */
@Injectable()
export class DocumentosDelCobroQuery implements DocumentosDelCobroPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async deEseCliente(clienteId: string, documentoIds: string[]): Promise<Set<string>> {
    const ids = [...new Set(documentoIds.filter((id) => UUID.test(id)).map((id) => id.toLowerCase()))];
    if (ids.length === 0 || !UUID.test(clienteId)) return new Set();
    const filas: Array<{ id: string }> = await this.dataSource.query(
      `SELECT v.id::text AS id
         FROM comprobantes_venta v
        WHERE v.tenant_id = $1 AND v.id = ANY($2::uuid[]) AND v.cliente_id = $3::uuid
       UNION
       SELECT nd.id::text AS id
         FROM notas_debito nd
         JOIN comprobantes_venta v ON v.id = nd.comprobante_id AND v.tenant_id = nd.tenant_id
        WHERE nd.tenant_id = $1 AND nd.id = ANY($2::uuid[]) AND v.cliente_id = $3::uuid`,
      [TenantContext.currentTenantId(), ids, clienteId],
    );
    return new Set(filas.map((f) => f.id.toLowerCase()));
  }
}
