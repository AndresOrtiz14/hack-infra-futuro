import { Injectable, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { CodigoEstadoTenant } from '../../domain/value-objects/estado-tenant.vo';
import { modulosDesdeFlagsLegado } from '../persistence/typeorm/modulos-desde-flags-legado';
import { traducirClavesModulo } from '@shared/domain/catalogo-modulos';

/**
 * Cuánto dura lo que se sabe del estado de un negocio: medio minuto.
 *
 * El guard lo pregunta en CADA escritura de todo el sistema, y una consulta por
 * venta sería peaje puro. Pero no puede durar mucho: al pagar, el negocio tiene
 * que volver a vender en menos de un minuto (O2-RN3), también en otra réplica
 * que no se enteró del pago.
 */
export const VIGENCIA_CACHE_MS = 30_000;

/**
 * Lo que el negocio contrató y tiene encendido: es lo que mira el guard de
 * módulos en CADA pedido, no solo en las escrituras.
 */
export interface AlcanceDelNegocio {
  /** El código del plan (`inicio`, `pyme`, `pro`). */
  plan: string;
  /**
   * Las claves que el negocio tiene encendidas en Configuración, o `null` si
   * el negocio no tiene configuración (no se sabe qué encendió: no se le
   * apaga nada por eso, pero el plan se sigue haciendo valer).
   */
  modulosActivos: readonly string[] | null;
}

/** Lo que el guard del plan necesita saber del negocio. */
export interface VigenciaDelNegocio {
  estado: CodigoEstadoTenant;
  /** Hasta cuándo cubre lo pagado: con él se sabe si está en pausa. */
  pagadoHasta: Date | null;
}

interface Recuerdo {
  estado: CodigoEstadoTenant | null;
  pagadoHasta: Date | null;
  alcance: AlcanceDelNegocio | null;
  venceEn: number;
}

interface Fila {
  estado: CodigoEstadoTenant;
  pagado_hasta?: Date | string | null;
  plan?: string | null;
  modulos_activos?: string[] | null;
  modulos?: { stockActivo?: boolean; usaRemitos?: boolean; emiteConSii?: boolean } | null;
}

/**
 * EL ESTADO DE CADA NEGOCIO, RECORDADO POCO RATO, para el guard del plan.
 *
 * `null` es "no sé": el negocio no está en la tabla (instalaciones viejas, o
 * las pruebas que firman un token sin registrar la empresa) o la base no
 * contestó. El guard deja pasar en los dos casos, igual que el tope de usuarios
 * del plan: bloquear por un dato que falta es dejar a alguien sin vender por un
 * problema nuestro.
 *
 * Los repositorios que cambian el estado le avisan (`olvidar`), así que en la
 * misma réplica el cambio se nota de inmediato; en las demás, al vencer.
 *
 * TAMBIÉN RECUERDA EL PLAN Y LOS MÓDULOS ENCENDIDOS (24-10-2026), en la misma
 * fila y con la misma consulta: el guard de módulos los pregunta en cada
 * pedido, lecturas incluidas, y una consulta más por pedido sería peaje puro.
 * Van acá y no en un caché aparte porque los que cambian el plan ya avisan a
 * este; el repositorio de la configuración avisa cuando cambian los módulos.
 */
@Injectable()
export class VigenciaDelPlanCache {
  private readonly logger = new Logger(VigenciaDelPlanCache.name);
  private readonly recuerdos = new Map<string, Recuerdo>();
  /** Reloj reemplazable, para que los tests no esperen medio minuto. */
  reloj: () => number = Date.now;

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async estadoDe(tenantId: string): Promise<CodigoEstadoTenant | null> {
    return (await this.recordar(tenantId))?.estado ?? null;
  }

  /** El estado y lo pagado, o `null` si no se sabe (el guard deja pasar). */
  async vigenciaDe(tenantId: string): Promise<VigenciaDelNegocio | null> {
    const recuerdo = await this.recordar(tenantId);
    if (recuerdo === null || recuerdo.estado === null) return null;
    return { estado: recuerdo.estado, pagadoHasta: recuerdo.pagadoHasta };
  }

  /**
   * El plan y los módulos encendidos del negocio, o `null` si no se sabe (no
   * está en la tabla, o la base no contestó). Con `null` el guard de módulos
   * decide solo con lo otorgado a la persona, como antes: bloquear por un dato
   * que falta es dejar a alguien sin trabajar por un problema nuestro.
   */
  async alcanceDe(tenantId: string): Promise<AlcanceDelNegocio | null> {
    return (await this.recordar(tenantId))?.alcance ?? null;
  }

  private async recordar(tenantId: string): Promise<Recuerdo | null> {
    const recuerdo = this.recuerdos.get(tenantId);
    if (recuerdo !== undefined && recuerdo.venceEn > this.reloj()) {
      return recuerdo;
    }
    try {
      // Una sola consulta por la llave primaria y el índice único de la
      // configuración. El `::text` es porque una base vieja puede tener
      // `tenant_id` como texto y otra como uuid: así el cruce anda en las dos.
      const filas: Fila[] = await this.dataSource.query(
        `SELECT t.estado, t.plan, t.pagado_hasta, c.jsonb_modulos_activos AS modulos_activos, c.jsonb_modulos AS modulos
           FROM tenancy_tenants t
           LEFT JOIN tenancy_configuraciones c ON c.tenant_id::text = t.id::text
          WHERE t.id = $1`,
        [tenantId],
      );
      const fila = filas[0];
      const nuevo: Recuerdo = {
        estado: fila?.estado ?? null,
        pagadoHasta: fila?.pagado_hasta == null ? null : new Date(fila.pagado_hasta),
        alcance: alcanceDeLaFila(fila),
        venceEn: this.reloj() + VIGENCIA_CACHE_MS,
      };
      this.recuerdos.set(tenantId, nuevo);
      return nuevo;
    } catch (error) {
      // Si la base no contesta NO se bloquea: si está caída la escritura igual
      // va a fallar, y si fue un hipo, un negocio al día no puede quedarse sin
      // vender por esto. Lo que falla no se recuerda.
      this.logger.error(
        `No pudimos leer el estado del plan del negocio ${tenantId}; se deja pasar`,
        error instanceof Error ? error.message : error,
      );
      return null;
    }
  }

  olvidar(tenantId: string): void {
    this.recuerdos.delete(tenantId);
  }

  olvidarTodo(): void {
    this.recuerdos.clear();
  }
}

/**
 * El plan y los módulos, como los lee el repositorio de la configuración: una
 * configuración anterior a la lista de módulos se lee desde sus cuatro flags
 * viejos (`modulosDesdeFlagsLegado`, la misma función). Sin plan en la fila no
 * hay alcance que hacer valer; sin configuración (`jsonb_modulos` es NOT NULL,
 * así que vacío quiere decir que no hay fila) no se sabe qué tiene encendido.
 */
function alcanceDeLaFila(fila: Fila | undefined): AlcanceDelNegocio | null {
  if (fila === undefined || typeof fila.plan !== 'string') return null;
  // Con las claves de hoy: una réplica de antes pudo guardar una vieja.
  if (Array.isArray(fila.modulos_activos)) return { plan: fila.plan, modulosActivos: traducirClavesModulo(fila.modulos_activos) };
  if (fila.modulos != null) return { plan: fila.plan, modulosActivos: modulosDesdeFlagsLegado(fila.modulos) };
  return { plan: fila.plan, modulosActivos: null };
}
