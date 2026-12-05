import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import {
  BandejaDeFacturasRepository,
  DocumentoDeLaBandeja,
  DocumentoQueLlego,
} from '../../../domain/repositories/bandeja-de-facturas.repository';
import { EstadoDelTimbre } from '../../../domain/factura-del-proveedor/timbre';

interface FilaDeLaBandeja {
  id: string;
  tipoDte: number;
  folio: number;
  rutEmisor: string;
  razonSocialEmisor: string;
  montoTotal: number;
  fechaEmision: string;
  remitente: string;
  recibidoEn: Date;
  timbre: EstadoDelTimbre;
  motivoDelTimbre: string | null;
  versiones: string | number;
  total: string | number;
}

/**
 * Lo pendiente: no descartado y, si es factura o exenta, sin una compra vigente
 * del proveedor con ese RUT, ese folio y el mismo papel (la exenta tiene su
 * propia numeración). Una nota de crédito o una guía nunca cuentan como
 * cargadas por compartir número con una factura: todavía no se cargan desde
 * acá, así que se quedan a la vista hasta que alguien las saque.
 */
const PENDIENTE = `
  b.tenant_id = $1::uuid
  AND b.descartado_en IS NULL
  AND NOT (
    b.tipo_dte IN (33, 34) AND EXISTS (
      SELECT 1
        FROM compras_facturas f
        JOIN compras_proveedores p ON p.id = f.proveedor_id
       WHERE f.tenant_id = b.tenant_id
         AND p.tenant_id = b.tenant_id
         AND p.rut = b.rut_emisor
         AND f.numero_documento = b.folio::text
         AND coalesce(f.tipo_documento, 'factura') =
             CASE WHEN b.tipo_dte = 34 THEN 'factura_exenta' ELSE 'factura' END
         AND f.estado <> 'anulada'
    )
  )`;

@Injectable()
export class BandejaDeFacturasTypeormRepository implements BandejaDeFacturasRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /**
   * Con `ON CONFLICT DO NOTHING` y no preguntando antes: el mismo documento
   * puede llegar en dos correos a la vez, y la pregunta previa la ganan los
   * dos. El índice único decide, y el choque no es un error sino la respuesta.
   */
  async guardarSiEsNuevo(documento: DocumentoQueLlego): Promise<boolean> {
    const filas = await this.dataSource.query<Array<{ id: string }>>(
      `INSERT INTO compras_bandeja_facturas
         (id, tenant_id, tipo_dte, folio, rut_emisor, razon_social_emisor, monto_total,
          fecha_emision, remitente, nombre_archivo, xml, huella, timbre, motivo_del_timbre, recibido_en)
       VALUES ($1, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
       ON CONFLICT (tenant_id, rut_emisor, tipo_dte, folio, huella) DO NOTHING
       RETURNING id`,
      [
        UniqueEntityId.crear().toString(),
        TenantContext.currentTenantId(),
        documento.tipoDte,
        documento.folio,
        documento.rutEmisor.slice(0, 12),
        documento.razonSocialEmisor.slice(0, 255),
        documento.montoTotal,
        documento.fechaEmision,
        documento.remitente.slice(0, 320),
        documento.nombreArchivo.slice(0, 255),
        documento.xml,
        documento.huella,
        documento.timbre,
        documento.motivoDelTimbre?.slice(0, 255) ?? null,
        documento.recibidoEn,
      ],
    );
    return filas.length === 1;
  }

  async porRevisar(tope: number): Promise<{ documentos: DocumentoDeLaBandeja[]; total: number }> {
    const filas = await this.dataSource.query<FilaDeLaBandeja[]>(
      `SELECT b.id,
              b.tipo_dte AS "tipoDte",
              b.folio,
              b.rut_emisor AS "rutEmisor",
              b.razon_social_emisor AS "razonSocialEmisor",
              b.monto_total AS "montoTotal",
              to_char(b.fecha_emision, 'YYYY-MM-DD') AS "fechaEmision",
              b.remitente,
              b.recibido_en AS "recibidoEn",
              b.timbre,
              b.motivo_del_timbre AS "motivoDelTimbre",
              (SELECT count(*)
                 FROM compras_bandeja_facturas v
                WHERE v.tenant_id = b.tenant_id
                  AND v.rut_emisor = b.rut_emisor
                  AND v.tipo_dte = b.tipo_dte
                  AND v.folio = b.folio
                  AND v.descartado_en IS NULL) AS versiones,
              count(*) OVER () AS total
         FROM compras_bandeja_facturas b
        WHERE ${PENDIENTE}
        ORDER BY b.recibido_en DESC
        LIMIT $2`,
      [TenantContext.currentTenantId(), tope],
    );
    return {
      total: filas.length === 0 ? 0 : Number(filas[0].total),
      documentos: filas.map(({ total: _total, versiones, recibidoEn, ...fila }) => ({
        ...fila,
        versiones: Number(versiones),
        recibidoEn: new Date(recibidoEn),
      })),
    };
  }

  async llegadosDesde(desde: Date): Promise<number> {
    const [fila] = await this.dataSource.query<Array<{ cuantos: string }>>(
      `SELECT count(*) AS cuantos
         FROM compras_bandeja_facturas
        WHERE tenant_id = $1::uuid AND recibido_en >= $2`,
      [TenantContext.currentTenantId(), desde],
    );
    return Number(fila?.cuantos ?? 0);
  }

  async archivo(id: UniqueEntityId): Promise<{ nombreArchivo: string; xml: string } | null> {
    const filas = await this.dataSource.query<Array<{ nombreArchivo: string; xml: string }>>(
      `SELECT nombre_archivo AS "nombreArchivo", xml
         FROM compras_bandeja_facturas
        WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      [id.toString(), TenantContext.currentTenantId()],
    );
    return filas[0] ?? null;
  }

  async descartar(id: UniqueEntityId, cuando: Date): Promise<boolean> {
    // Con Postgres, TypeORM devuelve un UPDATE como [filas, cuántas], no como
    // las filas a secas que devuelve un SELECT o un INSERT.
    const [, cuantas] = await this.dataSource.query<[unknown, number]>(
      `UPDATE compras_bandeja_facturas
          SET descartado_en = coalesce(descartado_en, $3)
        WHERE id = $1::uuid AND tenant_id = $2::uuid`,
      [id.toString(), TenantContext.currentTenantId(), cuando],
    );
    return cuantas === 1;
  }
}
