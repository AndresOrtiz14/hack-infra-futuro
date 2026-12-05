import { DataSource } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import {
  ConstanciaDelAgenteRepository,
  ConstanciaGuardada,
} from '../../domain/repositories/constancia-del-agente.repository';
import { LlaveDelAgentePort } from '../../application/ports/constancias-del-agente.port';
import {
  AgenteDelLocal,
  AgentesDelLocalRepository,
} from '../../application/agente/agentes-del-local.repository';

/**
 * LO DEL COBRO POR EL AGENTE EN POSTGRES (migración 1787300300000): la llave
 * pública del agente de cada local y las constancias firmadas que trajo la
 * pantalla. SQL a mano: son dos tablas chicas sin agregado detrás.
 */
export class SqlConstanciaDelAgenteRepository extends ConstanciaDelAgenteRepository {
  constructor(private readonly dataSource: DataSource) {
    super();
  }

  async deIntento(intentoId: string): Promise<ConstanciaGuardada | null> {
    const [fila]: Array<{ firmado: string; firma: string; recibida_el: Date }> =
      await this.dataSource.query(
        `SELECT "firmado", "firma", "recibida_el" FROM "pagos_constancias_del_agente" WHERE "tenant_id" = $1 AND "intento_id" = $2`,
        [TenantContext.currentTenantId(), intentoId.toLowerCase()],
      );
    return fila
      ? { firmado: fila.firmado, firma: fila.firma, recibidaEl: new Date(fila.recibida_el) }
      : null;
  }

  async guardar(intentoId: string, constancia: ConstanciaGuardada): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO "pagos_constancias_del_agente" ("intento_id", "tenant_id", "firmado", "firma", "recibida_el") VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT ("intento_id") DO NOTHING`,
      [
        intentoId.toLowerCase(),
        TenantContext.currentTenantId(),
        constancia.firmado,
        constancia.firma,
        constancia.recibidaEl,
      ],
    );
  }
}

export class SqlAgentesDelLocalRepository extends AgentesDelLocalRepository {
  constructor(private readonly dataSource: DataSource) {
    super();
  }

  async delLocal(sucursalId: string): Promise<AgenteDelLocal | null> {
    const [fila]: Array<{ agente_id: string | null; llave_cobros: string; guardado_en: Date }> =
      await this.dataSource.query(
        `SELECT "agente_id", "llave_cobros", "guardado_en" FROM "pagos_agentes_del_local" WHERE "tenant_id" = $1 AND "sucursal_id" = $2`,
        [TenantContext.currentTenantId(), sucursalId],
      );
    return fila
      ? {
          sucursalId,
          agenteId: fila.agente_id,
          llaveCobros: fila.llave_cobros,
          guardadoEn: new Date(fila.guardado_en),
        }
      : null;
  }

  async guardar(agente: AgenteDelLocal & { guardadoPor: string | null }): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO "pagos_agentes_del_local" ("tenant_id", "sucursal_id", "agente_id", "llave_cobros", "guardado_por", "guardado_en")
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT ("tenant_id", "sucursal_id") DO UPDATE SET "agente_id" = EXCLUDED."agente_id", "llave_cobros" = EXCLUDED."llave_cobros",
         "guardado_por" = EXCLUDED."guardado_por", "guardado_en" = EXCLUDED."guardado_en"`,
      [
        TenantContext.currentTenantId(),
        agente.sucursalId,
        agente.agenteId,
        agente.llaveCobros,
        agente.guardadoPor,
        agente.guardadoEn,
      ],
    );
  }
}

/** La llave sale del agente registrado para el local. */
export class LlaveDelAgenteDesdeElRegistro extends LlaveDelAgentePort {
  constructor(private readonly agentes: AgentesDelLocalRepository) {
    super();
  }

  async delLocal(sucursalId: string): Promise<string | null> {
    return (await this.agentes.delLocal(sucursalId))?.llaveCobros ?? null;
  }
}
