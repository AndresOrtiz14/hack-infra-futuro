import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { AmbienteDeEmisionPort } from '../../../domain/ports/ambiente-de-emision.port';
import { ConsumoDeFoliosPort } from '../../../domain/ports/consumo-de-folios.port';

/**
 * CUÁNTOS FOLIOS SE USARON, por tipo, contando los documentos que se timbraron.
 *
 * Por SQL y en una sola consulta: es una cuenta, no una regla, y no tiene por
 * qué rehidratar documentos (mismo criterio que `SaludFiscalQuery`). Solo del
 * ambiente activo, igual que los CAF que se comparan contra esto: los folios de
 * certificación no dicen nada del ritmo de venta real.
 */
@Injectable()
export class ConsumoDeFoliosQuery implements ConsumoDeFoliosPort {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly ambiente: AmbienteDeEmisionPort,
  ) {}

  async foliosUsadosDesde(desde: Date): Promise<Map<number, number>> {
    const filas: Array<{ tipo_dte: number; usados: number }> = await this.dataSource.query(
      `SELECT tipo_dte, count(*)::int AS usados
         FROM documentos_tributarios
        WHERE tenant_id = $1
          AND ambiente = $2
          AND folio IS NOT NULL
          AND timbrado_en >= $3
        GROUP BY tipo_dte`,
      [TenantContext.currentTenantId(), this.ambiente.actual().nombre, desde],
    );
    return new Map(filas.map((fila) => [Number(fila.tipo_dte), Number(fila.usados)]));
  }
}
