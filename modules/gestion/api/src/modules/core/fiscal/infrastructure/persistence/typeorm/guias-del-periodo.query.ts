import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { GuiasDelPeriodoPort } from '../../../domain/ports/guias-del-periodo.port';
import { AmbienteDeEmisionPort } from '../../../domain/ports/ambiente-de-emision.port';
import { GuiaDelPeriodo } from '../../../domain/libro-de-guias';

interface Fila {
  folio: number | string;
  estado: string;
  datos: {
    fechaEmision: string;
    indicadorTraslado?: number;
    receptor: { rut: string; razonSocial: string | null };
    totales: { neto: number; iva: number; total: number };
  };
  remito_estado: string | null;
  factura_tipo: number | string | null;
  factura_folio: number | string | null;
  factura_fecha: string | null;
}

/**
 * LAS GUÍAS ELECTRÓNICAS DE UN MES, CON SU DESPACHO Y SU FACTURA, para el libro
 * de guías. Lee por SQL las tablas de despacho (si el despacho se anuló y con
 * qué venta se facturó) en vez de cruzar al módulo: es una lectura de un
 * informe, y el libro la necesita en una sola pasada.
 *
 * La factura entra solo si es de ese mismo mes o antes: el libro anota "al
 * cierre del mes la factura que la cubre"; la que se hace el mes siguiente va
 * en el libro de ese mes que no es este.
 *
 * LOS FOLIOS QUEMADOS TAMBIÉN (24-10-2026). La guía que el SII rechazó y se
 * volvió a mandar queda con folio nuevo, y el folio anterior pasa al registro
 * de anulados (`fiscal_folios_anulados`). Leyendo solo el documento, ese folio
 * desaparecía del libro y `TotFolAnulado` quedaba bajo. Cada uno vuelve como
 * la guía rechazada que fue, con la fecha y el receptor de su documento.
 */
@Injectable()
export class GuiasDelPeriodoQuery implements GuiasDelPeriodoPort {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly ambiente: AmbienteDeEmisionPort,
  ) {}

  async entre(desde: string, hasta: string): Promise<GuiaDelPeriodo[]> {
    const filas: Fila[] = await this.dataSource.query(
      `SELECT g.folio, g.estado, g.datos_origen AS datos,
              r.estado AS remito_estado,
              f.tipo_dte AS factura_tipo, f.folio AS factura_folio, f.datos_origen->>'fechaEmision' AS factura_fecha
         FROM documentos_tributarios g
         LEFT JOIN despacho_remitos r ON r.id = g.documento_origen_id AND r.tenant_id = g.tenant_id
         LEFT JOIN documentos_tributarios f
                ON f.tenant_id = g.tenant_id
               AND f.documento_origen_id = r.venta_id
               AND f.folio IS NOT NULL
               AND f.estado <> 'rechazado'
               AND (((f.datos_origen->>'fechaEmision')::timestamptz) AT TIME ZONE 'America/Santiago')::date <= $4::date
        WHERE g.tenant_id = $1
          AND g.tipo_dte = 52
          AND g.folio IS NOT NULL
          AND g.ambiente = $2
          AND (((g.datos_origen->>'fechaEmision')::timestamptz) AT TIME ZONE 'America/Santiago')::date BETWEEN $3::date AND $4::date
       UNION ALL
       SELECT a.folio, 'rechazado' AS estado, g.datos_origen AS datos,
              NULL::varchar AS remito_estado,
              NULL::integer AS factura_tipo, NULL::integer AS factura_folio, NULL::text AS factura_fecha
         FROM fiscal_folios_anulados a
         JOIN documentos_tributarios g ON g.id = a.dte_id AND g.tenant_id = a.tenant_id
        WHERE a.tenant_id = $1
          AND a.tipo_dte = 52
          AND g.ambiente = $2
          AND (((g.datos_origen->>'fechaEmision')::timestamptz) AT TIME ZONE 'America/Santiago')::date BETWEEN $3::date AND $4::date
        ORDER BY folio`,
      [TenantContext.currentTenantId(), this.ambiente.actual().nombre, desde, hasta],
    );
    return filas.map((f) => ({
      folio: Number(f.folio),
      fecha: new Date(f.datos.fechaEmision),
      estado: f.estado,
      indicadorTraslado: f.datos.indicadorTraslado ?? 1,
      rutReceptor: f.datos.receptor.rut,
      razonSocialReceptor: f.datos.receptor.razonSocial,
      neto: f.datos.totales.neto,
      iva: f.datos.totales.iva,
      total: f.datos.totales.total,
      anulada: f.remito_estado === 'anulado',
      factura:
        f.factura_folio !== null && f.factura_tipo !== null && f.factura_fecha !== null
          ? { tipoDte: Number(f.factura_tipo), folio: Number(f.factura_folio), fecha: new Date(f.factura_fecha) }
          : null,
    }));
  }
}
