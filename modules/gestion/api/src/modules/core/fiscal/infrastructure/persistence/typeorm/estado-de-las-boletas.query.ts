import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { EmisionDelNegocioPort } from '../../../domain/ports/emision-del-negocio.port';
import {
  DocumentoDeLaVenta,
  estadoAnteElSii,
  HORAS_PARA_EL_VEREDICTO,
  IntentoDeEmision,
  LecturaDelEstado,
  MINUTOS_DE_GRACIA_DEL_SOBRE,
  MINUTOS_PARA_SALIR,
} from '../../../domain/estado-ante-el-sii';

/**
 * Desde cuándo un reintento a futuro dejó de ser espera y es una mano humana.
 * Es el mismo umbral de la bandeja de detenidos del buzón
 * (`RETENIDO_DESDE_HORAS`): el buzón por su cuenta nunca aparta una fila más
 * de una hora.
 */
const RETENIDO_DESDE_HORAS = 24;

/** El evento que arma el documento de una venta. Su fila en el buzón es el "intento". */
const EVENTO_DE_LA_VENTA = 'comprobante.emitido';

/** Cuántas boletas están trabadas o sin salir, para el aviso del Resumen. */
export interface ResumenDeLasBoletas {
  /** Documentos que pasaron su plazo sin salir, o salieron y no se sabe si llegaron. */
  trabadas: number;
  /** Ventas cobradas cuyo documento nunca se armó. */
  sinBoleta: number;
  /** De esas, las que el sistema dejó de intentar solo: se emiten con el botón. */
  paraEmitir: number;
}

/** Un sobre que salió y el SII no contestó si lo recibió: sus folios esperan que alguien lo revise. */
export interface EnvioEnDuda {
  sobreId: string;
  /** 'boleta' o 'dte' (facturas y notas). */
  tipoSobre: string;
  /** Cuándo salió, ISO. */
  enviadoEn: string;
  cantidadDocumentos: number;
  /** Lo que va adentro: con esto se busca en el SII y se reconoce la venta. */
  documentos: Array<{ tipoDte: number; folio: number | null; ventaId: string | null }>;
}

/**
 * Un sobre que el SII recibió y del que, después de unas 48 consultas, todavía
 * no dice si aceptó (`sin_respuesta`): dejó de consultarse solo y sus
 * documentos siguen esperando. Se vuelve a consultar con
 * `POST /fiscal/procesos/sobres/:sobreId/reconsultar` (F4.4 del 01-12).
 */
export interface EnvioSinRespuesta extends EnvioEnDuda {
  /** El número de seguimiento del SII: con él se busca el envío en el sitio del SII. */
  trackId: string | null;
  /** La última vez que se le preguntó al SII, ISO. */
  ultimaConsultaEn: string | null;
  /**
   * Lo que dijo el SII, si dijo algo (R1.5 del repaso 1, 02-12-2026). El
   * envío que se manda a revisión porque la respuesta no se pudo leer también
   * queda 'sin_respuesta', pero el SII sí contestó: con esto la pantalla dice
   * "El SII contestó X" en vez de "no ha contestado". `null` si solo se agotaron
   * las consultas. Campo nuevo: el front de antes lo ignora.
   */
  glosa?: string | null;
}

/** Una venta que quedó sin boleta y que el sistema dejó de intentar: su fila en el buzón. */
export interface VentaSinBoleta {
  ventaId: string;
  /** La fila del buzón que se devuelve a la cola para emitirla. */
  filaId: string;
  /** 'boleta' o 'factura', y si lleva IVA: con eso se sabe qué folios hacen falta. */
  tipoDocumento: string;
  afecta: boolean;
}

/**
 * EL ESTADO REAL DE LAS BOLETAS, LEÍDO DE DONDE ESTÁ.
 *
 * Junta lo que hasta ahora vivía en tres partes que nadie miraba juntas: el
 * documento tributario y su estado, el sobre en que viaja, y la fila del buzón
 * que lo arma (cuando la venta todavía no tiene documento). La regla que decide
 * qué le corresponde a cada venta es pura y está en
 * `domain/estado-ante-el-sii.ts`; esto solo trae las filas.
 *
 * Va por SQL, igual que `FoliosPorOrigenQuery` y `/salud/fiscal`: es lectura,
 * en lote para la lista de ventas, y no tiene por qué rehidratar agregados.
 */
@Injectable()
export class EstadoDeLasBoletasQuery {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    /**
     * Si el negocio emite. Sin la emisión encendida una venta nunca tiene
     * documento y eso no es "sin boleta": el negocio eligió no emitir acá. Lo
     * que se lee entonces es solo el documento que exista (el de antes de
     * apagarla).
     */
    private readonly emision: EmisionDelNegocioPort,
  ) {}

  /** `ventaId → estado`. La venta a la que no le aplica (comprobante interno, negocio que no emite) no aparece. */
  async porVenta(ventaIds: readonly string[], ahora: Date = new Date()): Promise<Map<string, LecturaDelEstado>> {
    const unicos = [...new Set(ventaIds.filter(Boolean))];
    if (unicos.length === 0) return new Map();
    const tenantId = TenantContext.currentTenantId();
    const [documentos, intentos] = await Promise.all([
      this.documentosDe(tenantId, unicos),
      this.emision.estaEncendida().then((emite) => (emite ? this.intentosDe(tenantId, unicos, ahora) : new Map<string, IntentoDeEmision>())),
    ]);
    const resultado = new Map<string, LecturaDelEstado>();
    for (const id of unicos) {
      const lectura = estadoAnteElSii(documentos.get(id) ?? null, intentos.get(id) ?? null, ahora);
      if (lectura !== null) resultado.set(id, lectura);
    }
    return resultado;
  }

  /** Lo que el Resumen tiene que avisar. Cuenta en la base, no trae filas. */
  async resumen(ahora: Date = new Date()): Promise<ResumenDeLasBoletas> {
    const tenantId = TenantContext.currentTenantId();
    const [trabadas] = await this.dataSource.query<Array<{ cantidad: number }>>(
      // Los tres atascos de `estadoAnteElSii`, en SQL: timbrado sin sobre pasada
      // la hora legal, sobre a medio mandar pasada la gracia, y sobre mandado
      // sin veredicto pasadas las 48 h.
      `SELECT count(*)::int AS cantidad
         FROM documentos_tributarios dt
         LEFT JOIN sobres_envio s ON s.id = dt.sobre_id AND s.tenant_id = dt.tenant_id
        WHERE dt.tenant_id = $1
          AND (
                (dt.estado IN ('pendiente', 'timbrado') AND dt.sobre_id IS NULL
                   AND (dt.timbrado_en IS NULL OR dt.timbrado_en < $2))
             OR (dt.estado IN ('pendiente', 'timbrado') AND s.estado = 'enviando' AND s.enviado_en < $3)
             OR (dt.estado = 'enviado' AND s.enviado_en < $4)
          )`,
      [
        tenantId,
        new Date(ahora.getTime() - MINUTOS_PARA_SALIR * 60_000),
        new Date(ahora.getTime() - MINUTOS_DE_GRACIA_DEL_SOBRE * 60_000),
        new Date(ahora.getTime() - HORAS_PARA_EL_VEREDICTO * 3_600_000),
      ],
    );
    if (!(await this.emision.estaEncendida())) {
      return { trabadas: trabadas.cantidad, sinBoleta: 0, paraEmitir: 0 };
    }
    const [sinBoleta] = await this.dataSource.query<Array<{ sin_boleta: number; para_emitir: number }>>(
      `SELECT count(*)::int AS sin_boleta,
              count(*) FILTER (WHERE ${DETENIDA})::int AS para_emitir
         FROM outbox_events e
        WHERE ${SIN_DOCUMENTO}
          AND (e.last_error IS NOT NULL OR ${DETENIDA})`,
      [tenantId, EVENTO_DE_LA_VENTA, retenidaDesde(ahora)],
    );
    return { trabadas: trabadas.cantidad, sinBoleta: sinBoleta.sin_boleta, paraEmitir: sinBoleta.para_emitir };
  }

  /**
   * LOS ENVÍOS EN DUDA, con lo que llevan adentro. Son los sobres que quedaron
   * 'enviando' pasada la gracia (el mismo plazo que usa el armador de sobres
   * para retenerlos): el SII no contestó y nadie sabe si los recibió. Es lo que
   * el administrador revisa con el SII antes de resolverlo.
   */
  async enviosEnDuda(ahora: Date = new Date()): Promise<EnvioEnDuda[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.query<
      Array<{
        id: string;
        tipo_sobre: string;
        enviado_en: Date;
        cantidad_documentos: number;
        tipo_dte: number | null;
        folio: number | string | null;
        documento_origen_id: string | null;
      }>
    >(
      `SELECT s.id, s.tipo_sobre, s.enviado_en, s.cantidad_documentos,
              dt.tipo_dte, dt.folio, dt.documento_origen_id
         FROM sobres_envio s
         LEFT JOIN documentos_tributarios dt ON dt.sobre_id = s.id AND dt.tenant_id = s.tenant_id
        WHERE s.tenant_id = $1 AND s.estado = 'enviando' AND s.enviado_en < $2
        ORDER BY s.enviado_en ASC, dt.folio ASC`,
      [tenantId, new Date(ahora.getTime() - MINUTOS_DE_GRACIA_DEL_SOBRE * 60_000)],
    );
    const porSobre = new Map<string, EnvioEnDuda>();
    for (const f of filas) {
      const sobre = porSobre.get(f.id) ?? {
        sobreId: f.id,
        tipoSobre: f.tipo_sobre,
        enviadoEn: new Date(f.enviado_en).toISOString(),
        cantidadDocumentos: Number(f.cantidad_documentos),
        documentos: [],
      };
      if (f.tipo_dte !== null) {
        sobre.documentos.push({
          tipoDte: Number(f.tipo_dte),
          folio: f.folio === null ? null : Number(f.folio),
          ventaId: f.documento_origen_id,
        });
      }
      porSobre.set(f.id, sobre);
    }
    return [...porSobre.values()];
  }

  /**
   * LOS ENVÍOS QUE EL SII NO CONTESTÓ (F4.4 del 01-12): sobres 'sin_respuesta',
   * más viejos primero, con lo que llevan adentro. Es la lista del botón
   * "Volver a consultar".
   */
  async enviosSinRespuesta(): Promise<EnvioSinRespuesta[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.query<
      Array<{
        id: string;
        tipo_sobre: string;
        enviado_en: Date;
        cantidad_documentos: number;
        track_id: string | null;
        ultima_consulta_en: Date | null;
        glosa: string | null;
        tipo_dte: number | null;
        folio: number | string | null;
        documento_origen_id: string | null;
      }>
    >(
      `SELECT s.id, s.tipo_sobre, s.enviado_en, s.cantidad_documentos, s.track_id, s.ultima_consulta_en, s.glosa,
              dt.tipo_dte, dt.folio, dt.documento_origen_id
         FROM sobres_envio s
         LEFT JOIN documentos_tributarios dt ON dt.sobre_id = s.id AND dt.tenant_id = s.tenant_id
        WHERE s.tenant_id = $1 AND s.estado = 'sin_respuesta'
        ORDER BY s.enviado_en ASC, dt.folio ASC`,
      [tenantId],
    );
    const porSobre = new Map<string, EnvioSinRespuesta>();
    for (const f of filas) {
      const sobre = porSobre.get(f.id) ?? {
        sobreId: f.id,
        tipoSobre: f.tipo_sobre,
        enviadoEn: new Date(f.enviado_en).toISOString(),
        cantidadDocumentos: Number(f.cantidad_documentos),
        trackId: f.track_id,
        ultimaConsultaEn: f.ultima_consulta_en === null ? null : new Date(f.ultima_consulta_en).toISOString(),
        glosa: f.glosa,
        documentos: [],
      };
      if (f.tipo_dte !== null) {
        sobre.documentos.push({
          tipoDte: Number(f.tipo_dte),
          folio: f.folio === null ? null : Number(f.folio),
          ventaId: f.documento_origen_id,
        });
      }
      porSobre.set(f.id, sobre);
    }
    return [...porSobre.values()];
  }

  /**
   * Las ventas sin boleta que el sistema dejó de intentar, para emitirlas.
   * Con `ventaIds`, solo esas; sin, todas las del negocio.
   */
  async sinBoletaDetenidas(ventaIds: readonly string[] | null, ahora: Date = new Date()): Promise<VentaSinBoleta[]> {
    if (!(await this.emision.estaEncendida())) return [];
    const tenantId = TenantContext.currentTenantId();
    const params: unknown[] = [tenantId, EVENTO_DE_LA_VENTA, retenidaDesde(ahora)];
    if (ventaIds !== null) params.push([...new Set(ventaIds)]);
    const filas = await this.dataSource.query<
      Array<{ id: string; aggregate_id: string; tipo_documento: string | null; afecto: boolean | string | null }>
    >(
      `SELECT e.id, e.aggregate_id,
              e.payload->>'tipoDocumento' AS tipo_documento,
              e.payload->'snapshot'->>'afecto' AS afecto
         FROM outbox_events e
        WHERE ${SIN_DOCUMENTO}
          AND ${DETENIDA}
          ${ventaIds !== null ? 'AND e.aggregate_id = ANY($4::uuid[])' : ''}
        ORDER BY e.occurred_on ASC`,
      params,
    );
    return filas.map((f) => ({
      ventaId: f.aggregate_id,
      filaId: f.id,
      tipoDocumento: f.tipo_documento ?? 'boleta',
      // Sin el dato se asume afecta: es lo que es casi toda venta, y pedir los
      // folios de la boleta común es lo menos sorprendente.
      afecta: f.afecto === null ? true : f.afecto === true || f.afecto === 'true',
    }));
  }

  private async documentosDe(tenantId: string, ids: string[]): Promise<Map<string, DocumentoDeLaVenta>> {
    const filas = await this.dataSource.query<
      Array<{
        documento_origen_id: string;
        estado: string;
        timbrado_en: Date | null;
        sobre_estado: string | null;
        sobre_enviado_en: Date | null;
        motivo_rechazo: string | null;
      }>
    >(
      `SELECT dt.documento_origen_id, dt.estado, dt.timbrado_en, dt.motivo_rechazo,
              s.estado AS sobre_estado, s.enviado_en AS sobre_enviado_en
         FROM documentos_tributarios dt
         LEFT JOIN sobres_envio s ON s.id = dt.sobre_id AND s.tenant_id = dt.tenant_id
        WHERE dt.tenant_id = $1
          AND dt.documento_origen_id = ANY($2::uuid[])`,
      [tenantId, ids],
    );
    return new Map(
      filas.map((f) => [
        f.documento_origen_id,
        {
          estado: f.estado,
          timbradoEn: f.timbrado_en === null ? null : new Date(f.timbrado_en),
          sobre:
            f.sobre_estado === null || f.sobre_enviado_en === null
              ? null
              : { estado: f.sobre_estado, enviadoEn: new Date(f.sobre_enviado_en) },
          motivoRechazo: f.motivo_rechazo ?? null,
        },
      ]),
    );
  }

  /**
   * La fila del buzón que arma el documento, SOLO si todavía no salió. Una fila
   * ya publicada es una venta cuyo manejador terminó bien: si no dejó documento
   * es porque no le correspondía (comprobante interno, negocio que no emite).
   */
  private async intentosDe(tenantId: string, ids: string[], ahora: Date): Promise<Map<string, IntentoDeEmision>> {
    const filas = await this.dataSource.query<
      Array<{ aggregate_id: string; detenido: boolean; con_error: boolean }>
    >(
      `SELECT e.aggregate_id,
              bool_or(${DETENIDA}) AS detenido,
              bool_or(e.last_error IS NOT NULL) AS con_error
         FROM outbox_events e
        WHERE e.tenant_id = $1
          AND e.event_name = $2
          AND e.published_at IS NULL
          AND COALESCE(e.payload->>'tipoDocumento', '') <> 'ticket'
          AND e.aggregate_id = ANY($4::uuid[])
        GROUP BY e.aggregate_id`,
      [tenantId, EVENTO_DE_LA_VENTA, retenidaDesde(ahora), ids],
    );
    return new Map(filas.map((f) => [f.aggregate_id, { detenido: f.detenido, conError: f.con_error }]));
  }
}

function retenidaDesde(ahora: Date): Date {
  return new Date(ahora.getTime() + RETENIDO_DESDE_HORAS * 3_600_000);
}

/** La fila se rindió, o alguien la apartó. Usa `$3` = `retenidaDesde`. */
const DETENIDA = `(e.fracasado_en IS NOT NULL OR e.next_attempt_at > $3)`;

/**
 * La fila de la venta sigue sin salir y la venta todavía no tiene documento.
 * El comprobante interno no cuenta: no lleva documento nunca, y si su fila se
 * trabó fue por otra cosa (la caja, el stock), no por la boleta.
 * Usa `$1` = tenant y `$2` = el evento.
 */
const SIN_DOCUMENTO = `e.tenant_id = $1
          AND e.event_name = $2
          AND e.published_at IS NULL
          AND COALESCE(e.payload->>'tipoDocumento', '') <> 'ticket'
          AND NOT EXISTS (
                SELECT 1 FROM documentos_tributarios dt
                 WHERE dt.tenant_id = e.tenant_id AND dt.documento_origen_id = e.aggregate_id
              )`;
