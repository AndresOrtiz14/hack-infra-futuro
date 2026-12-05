import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, QueryFailedError } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { Tenant } from '../../../domain/entities/tenant.entity';
import { ConceptoDelPago, PagoDelPlan, ProveedorDePago } from '../../../domain/entities/pago-del-plan.entity';
import {
  PagoDelPlanRepository,
  ResultadoRegistroDePago,
} from '../../../domain/repositories/pago-del-plan.repository';
import { Plan } from '../../../domain/value-objects/plan.vo';
import { PagoDelPlanOrmEntity } from './pago-del-plan.orm-entity';
import { TenantOrmEntity } from './tenant.orm-entity';
import { TypeOrmTenantRepository, columnasDelPlan } from './typeorm-tenant.repository';
import { VigenciaDelPlanCache } from '../../nest/vigencia-del-plan.cache';

/** Código Postgres de "unique_violation". */
const PG_VIOLACION_DE_UNICO = '23505';
/** El índice que hace idempotente el registro (migración `1785560000000`). */
const INDICE_DE_REFERENCIA = 'UQ_tenancy_pagos_del_plan_referencia';

/**
 * Adapter TypeORM de `PagoDelPlanRepository`.
 *
 * La tabla de pagos NO se filtra por el negocio de la sesión: la consola de la
 * plataforma registra pagos de otros negocios y el webhook de la pasarela llega
 * sin sesión. El negocio va siempre explícito, por parámetro.
 */
@Injectable()
export class TypeOrmPagoDelPlanRepository implements PagoDelPlanRepository {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly vigencia: VigenciaDelPlanCache,
  ) {}

  async registrarAtomico(
    tenantId: UniqueEntityId,
    proveedor: string,
    referenciaExterna: string,
    aplicar: (tenant: Tenant) => PagoDelPlan,
  ): Promise<ResultadoRegistroDePago> {
    try {
      const resultado = await this.dataSource.transaction(async (manager) => {
        // Un lock trabado no puede congelar el webhook ni la consola para
        // siempre: a los 5 s falla y el que llamó reintenta.
        await manager.query(`SET LOCAL lock_timeout = '5s'`);

        // (1) La fila del negocio, tomada. Lo que venga después (mirar si el
        // pago ya estaba, calcular desde qué fecha corre) se lee con el lock.
        const tomada: Array<{ id: string }> = await manager.query(
          `SELECT id FROM tenancy_tenants WHERE id = $1 FOR UPDATE`,
          [tenantId.toString()],
        );
        if (tomada.length === 0) {
          return { estado: 'negocio-no-encontrado' as const };
        }
        const tenant = await this.tenantCon(manager, tenantId);
        if (tenant === null) {
          return { estado: 'negocio-no-encontrado' as const };
        }

        // (2) Idempotencia bajo el lock: el que perdió la carrera esperó el
        // commit del ganador, ve el pago y sale sin tocar nada.
        const existente = await manager.findOne(PagoDelPlanOrmEntity, {
          where: { proveedor, referenciaExterna },
        });
        if (existente !== null) {
          return { estado: 'ya-estaba' as const, pago: pagoDesdeOrm(existente), tenant };
        }

        // (3) La regla (dominio, sin I/O) y las dos escrituras juntas.
        const pago = aplicar(tenant);
        await manager.insert(PagoDelPlanOrmEntity, pagoAOrm(pago));
        await manager.update(TenantOrmEntity, { id: tenantId.toString() }, columnasDelPlan(tenant));
        return { estado: 'registrado' as const, pago, tenant };
      });
      // Pagó: en esta réplica vuelve a vender al tiro, sin esperar el caché.
      if (resultado.estado === 'registrado') this.vigencia.olvidar(tenantId.toString());
      return resultado;
    } catch (error) {
      // La misma referencia para OTRO negocio no pasa por el lock del de acá:
      // choca contra el índice. Tampoco es un 500, es "ese pago ya existe".
      if (!esChoqueDeReferencia(error)) throw error;
      const existente = await this.dataSource.manager.findOne(PagoDelPlanOrmEntity, {
        where: { proveedor, referenciaExterna },
      });
      if (existente === null) throw error;
      return { estado: 'ya-estaba', pago: pagoDesdeOrm(existente), tenant: null };
    }
  }

  /** Un solo INSERT: la fila del negocio no se toma ni se escribe. */
  async anotarSinTocarElNegocio(pago: PagoDelPlan): Promise<'registrado' | 'ya_estaba'> {
    try {
      await this.dataSource.manager.insert(PagoDelPlanOrmEntity, pagoAOrm(pago));
      return 'registrado';
    } catch (error) {
      if (esChoqueDeReferencia(error)) return 'ya_estaba';
      throw error;
    }
  }

  async listarDelNegocio(tenantId: UniqueEntityId): Promise<PagoDelPlan[]> {
    const filas = await this.dataSource.manager.find(PagoDelPlanOrmEntity, {
      where: { tenantId: tenantId.toString() },
      order: { pagadoEl: 'DESC', creadoEl: 'DESC' },
    });
    return filas.map(pagoDesdeOrm);
  }

  /** El negocio leído con la conexión de la transacción, con la misma traducción que su repositorio. */
  private tenantCon(manager: EntityManager, tenantId: UniqueEntityId): Promise<Tenant | null> {
    return new TypeOrmTenantRepository(manager.getRepository(TenantOrmEntity)).buscarPorId(tenantId);
  }
}

function esChoqueDeReferencia(error: unknown): boolean {
  if (!(error instanceof QueryFailedError)) return false;
  const driver = error.driverError as { code?: string; constraint?: string } | undefined;
  return driver?.code === PG_VIOLACION_DE_UNICO && driver.constraint === INDICE_DE_REFERENCIA;
}

function pagoAOrm(pago: PagoDelPlan): Omit<PagoDelPlanOrmEntity, 'creadoEl'> {
  return {
    id: pago.id.toString(),
    tenantId: pago.tenantId.toString(),
    proveedor: pago.proveedor,
    referenciaExterna: pago.referenciaExterna,
    plan: pago.plan.codigo,
    monto: pago.monto.pesos,
    periodoDesde: pago.periodoDesde,
    periodoHasta: pago.periodoHasta,
    estado: pago.estado,
    registradoPor: pago.registradoPor,
    nota: pago.nota,
    concepto: pago.concepto,
    pagadoEl: pago.pagadoEl,
  };
}

function pagoDesdeOrm(fila: PagoDelPlanOrmEntity): PagoDelPlan {
  return PagoDelPlan.desdePersistencia(
    {
      tenantId: UniqueEntityId.desde(fila.tenantId),
      proveedor: fila.proveedor as ProveedorDePago,
      referenciaExterna: fila.referenciaExterna,
      plan: Plan.desdeCodigo(fila.plan),
      monto: Money.desdePesos(fila.monto),
      periodoDesde: fila.periodoDesde,
      periodoHasta: fila.periodoHasta,
      estado: 'aprobado',
      registradoPor: fila.registradoPor,
      nota: fila.nota,
      concepto: fila.concepto as ConceptoDelPago,
      pagadoEl: fila.pagadoEl,
    },
    UniqueEntityId.desde(fila.id),
  );
}
