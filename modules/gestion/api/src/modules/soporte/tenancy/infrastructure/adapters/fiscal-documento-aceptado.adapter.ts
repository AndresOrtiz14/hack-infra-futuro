import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import {
  DocumentoAceptadoPorElSii,
  DocumentoAceptadoPorElSiiPort,
} from '../../domain/ports/documento-aceptado-por-el-sii.port';

/**
 * Lee el ambiente y el RUT emisor del documento por SQL, como las demás
 * lecturas entre módulos: es un dato de dos columnas y no justifica cruzar al
 * dominio fiscal (que además depende de tenancy).
 */
@Injectable()
export class FiscalDocumentoAceptadoAdapter implements DocumentoAceptadoPorElSiiPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async buscar(dteId: string): Promise<DocumentoAceptadoPorElSii | null> {
    const filas: Array<{ ambiente: string | null; rut_emisor: string | null }> = await this.dataSource.query(
      `SELECT ambiente, datos_origen->'emisor'->>'rut' AS rut_emisor
         FROM documentos_tributarios
        WHERE tenant_id = $1 AND id = $2`,
      [TenantContext.currentTenantId(), dteId],
    );
    const [fila] = filas;
    return fila === undefined ? null : { ambiente: fila.ambiente, rutEmisor: fila.rut_emisor };
  }
}
