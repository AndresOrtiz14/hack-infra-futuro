import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { FALLOS_PARA_DETENERSE } from '../../../domain/entities/pedido-automatico-de-folios.entity';

/**
 * Consulta CROSS-tenant para los crons fiscales (Track G2): qué tenants
 * tienen trabajo pendiente. Es deliberadamente de infraestructura (los repos
 * de dominio son tenant-scoped vía `TenantContext`; esto es el paso previo
 * que decide QUÉ scopes abrir). Sin esto, los crons solo verían al tenant
 * `__default__` y el resto quedaría timbrado sin enviarse jamás.
 */
@Injectable()
export class FiscalTenantsPendientesQuery {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /** Tenants con DTEs 'timbrado' esperando sobre. */
  async conEnviosPendientes(): Promise<string[]> {
    const filas: Array<{ tenant_id: string }> = await this.dataSource.query(
      `SELECT DISTINCT tenant_id FROM documentos_tributarios WHERE estado = 'timbrado'`,
    );
    return filas.map((f) => f.tenant_id);
  }

  /**
   * Tenants con CAF o certificado cargado, o sea con vigencias que evaluar.
   * Sin esto, `manejarVencimientos` corría fuera de todo scope: `cafs.listar()`
   * devolvía siempre `[]` (filtra por `__default__`) y NINGÚN tenant recibió
   * jamás el aviso de CAF ni de certificado por vencer.
   */
  async conVigenciasPorVencer(): Promise<string[]> {
    const filas: Array<{ tenant_id: string }> = await this.dataSource.query(
      `SELECT tenant_id FROM cafs
       UNION
       SELECT tenant_id FROM certificados_digitales`,
    );
    return filas.map((f) => f.tenant_id);
  }

  /**
   * Tenants que le deben el resumen de ventas diarias al SII: los que alguna
   * vez emitieron una boleta. La obligación del RCOF nace con la primera
   * boleta y desde ahí es DIARIA, incluidos los días sin ventas — por eso el
   * filtro es "emitió alguna vez", no "emitió ayer".
   */
  async queDebenReportarConsumo(): Promise<string[]> {
    const filas: Array<{ tenant_id: string }> = await this.dataSource.query(
      `SELECT DISTINCT tenant_id FROM documentos_tributarios WHERE tipo_dte IN (39, 41)`,
    );
    return filas.map((f) => f.tenant_id);
  }

  /**
   * Tenants con algún pedido automático de folios activo y no detenido. El
   * resto de lo que decide si se pide (si emite, si tiene certificado, cuántos
   * folios le quedan) lo mira el caso de uso dentro del negocio.
   */
  async conPedidoAutomaticoActivo(): Promise<string[]> {
    const filas: Array<{ tenant_id: string }> = await this.dataSource.query(
      `SELECT DISTINCT tenant_id FROM fiscal_pedido_automatico_folios WHERE activo AND fallos_seguidos < $1`,
      [FALLOS_PARA_DETENERSE],
    );
    return filas.map((f) => f.tenant_id);
  }

  /** Tenants con sobres 'enviado' cuya próxima consulta ya venció. */
  async conConsultasPendientes(ahora: Date): Promise<string[]> {
    const filas: Array<{ tenant_id: string }> = await this.dataSource.query(
      `SELECT DISTINCT tenant_id FROM sobres_envio WHERE estado = 'enviado' AND proxima_consulta_en <= $1`,
      [ahora],
    );
    return filas.map((f) => f.tenant_id);
  }
}
