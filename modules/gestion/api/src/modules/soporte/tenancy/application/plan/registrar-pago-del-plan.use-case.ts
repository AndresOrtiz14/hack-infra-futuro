import { Logger } from '@nestjs/common';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { Plan, CodigoPlan } from '../../domain/value-objects/plan.vo';
import { CodigoEstadoTenant } from '../../domain/value-objects/estado-tenant.vo';
import { PagoDelPlan, ProveedorDePago, sumarMeses } from '../../domain/entities/pago-del-plan.entity';
import { PagoDelPlanRepository } from '../../domain/repositories/pago-del-plan.repository';
import { ConfiguracionTenantRepository } from '../../domain/repositories/configuracion-tenant.repository';
import { ScopeDeTenantPort } from '../ports/scope-de-tenant.port';
import { PagoDelPlanInvalidoException, TenantNoEncontradoException } from '../../tenancy.exceptions';
import { planEnVenta } from './precios-por-plan';

/**
 * El período que cubre el pago, dicho de una de dos formas:
 *  - `{ desde, hasta }`: la pasarela dice exactamente qué período cobró.
 *  - `{ meses }`: la plataforma anota N meses a mano. Se cuentan desde el mayor
 *    entre hoy y el `pagadoHasta` que tenga el negocio (O4-RF4), y ese cálculo
 *    se hace CON LA FILA TOMADA: dos pagos a mano seguidos suman dos meses, no
 *    uno.
 */
export type PeriodoDelPago = { desde: Date; hasta: Date } | { meses: number };

export interface RegistrarPagoDelPlanInput {
  tenantId: string;
  /** 'flow' | 'simulada' (pasarela) o 'transferencia' | 'efectivo' | 'otro' (a mano). */
  proveedor: ProveedorDePago;
  /** Id del pago en el proveedor. Único por proveedor: repetirlo devuelve `ya_estaba`. */
  referenciaExterna: string;
  /** 'inicio' | 'pyme': el plan que se pagó; el negocio queda en ese plan. Pro ya no se cobra. */
  plan: string;
  /** Pesos, IVA incluido, entero. Lo que se cobró de verdad. */
  monto: number;
  periodo: PeriodoDelPago;
  /** Usuario de plataforma que lo anota; `null` si llegó de la pasarela. */
  registradoPor: string | null;
  nota?: string | null;
  /** Cuándo se pagó según el proveedor. Por defecto, `ahora`. */
  pagadoEl?: Date;
  /** Reloj por parámetro. Por defecto, ahora. */
  ahora?: Date;
}

export interface RegistrarPagoDelPlanOutput {
  /** `ya_estaba` = ese pago ya se había registrado; no se tocó nada. No es un error. */
  resultado: 'registrado' | 'ya_estaba';
  pagoId: string;
  tenantId: string;
  /** Cómo quedó el negocio (en `ya_estaba`, cómo está hoy). */
  plan: CodigoPlan | null;
  estado: CodigoEstadoTenant | null;
  pagadoHasta: string | null;
  periodoDesde: string;
  periodoHasta: string;
}

const MESES_MAXIMOS = 36;

/**
 * REGISTRAR UN PAGO DEL PLAN Y CORRER EL "PAGADO HASTA".
 *
 * Es la única puerta por la que un negocio pasa a estar pagado: la usa la
 * consola de la plataforma al anotar una transferencia (O4-RF4) y la usa la
 * pasarela cuando confirma un cobro (O3-RF6).
 *
 * - IDEMPOTENTE por (proveedor, referencia): el mismo pago avisado dos veces
 *   corre el mes una sola vez y la segunda vez responde `ya_estaba` (O3-RN1).
 * - Deja el negocio `activo` en el plan pagado, venga de la prueba o del modo
 *   consulta (O3-RN4). Una suspensión no se levanta sola.
 * - Si el plan cambió, los módulos siguen al plan nuevo, igual que al cambiar
 *   de plan en la prueba.
 *
 * Corre dentro del contexto del negocio que paga: el webhook de la pasarela
 * llega sin sesión y la consola llega con la sesión de OTRO negocio.
 */
export class RegistrarPagoDelPlanUseCase {
  private readonly logger = new Logger(RegistrarPagoDelPlanUseCase.name);

  constructor(
    private readonly pagos: PagoDelPlanRepository,
    private readonly configuraciones: ConfiguracionTenantRepository,
    private readonly scope: ScopeDeTenantPort,
  ) {}

  async execute(input: RegistrarPagoDelPlanInput): Promise<RegistrarPagoDelPlanOutput> {
    const ahora = input.ahora ?? new Date();
    // Un plan que ya no se vende no se cobra: ni a mano ni por la pasarela.
    const plan = planEnVenta(input.plan);
    // Afuera del lock: un monto con decimales se rechaza antes de tomar nada.
    const monto = Money.desdePesos(input.monto);
    if ('meses' in input.periodo) {
      const { meses } = input.periodo;
      if (!Number.isInteger(meses) || meses < 1 || meses > MESES_MAXIMOS) {
        throw new PagoDelPlanInvalidoException(`los meses van de 1 a ${MESES_MAXIMOS}`);
      }
    }
    const referencia = typeof input.referenciaExterna === 'string' ? input.referenciaExterna.trim() : '';
    if (referencia === '') {
      throw new PagoDelPlanInvalidoException('falta la referencia del pago');
    }
    const tenantId = UniqueEntityId.desde(input.tenantId);

    return this.scope.ejecutarEn(input.tenantId, async () => {
      // Un objeto y no un `let`: el valor se asigna adentro del callback, y así
      // el compilador no lo da por `null` para siempre.
      const antes: { plan: CodigoPlan | null } = { plan: null };
      const resultado = await this.pagos.registrarAtomico(
        tenantId,
        input.proveedor,
        referencia,
        (tenant) => {
          antes.plan = tenant.plan.codigo;
          const { desde, hasta } = this.periodoDe(input.periodo, tenant.pagadoHasta, ahora);
          const pago = PagoDelPlan.crear({
            tenantId,
            proveedor: input.proveedor,
            referenciaExterna: referencia,
            plan,
            monto,
            periodoDesde: desde,
            periodoHasta: hasta,
            registradoPor: input.registradoPor,
            nota: input.nota ?? null,
            pagadoEl: input.pagadoEl ?? ahora,
          });
          tenant.registrarPago(plan, hasta);
          return pago;
        },
      );

      if (resultado.estado === 'negocio-no-encontrado') {
        throw new TenantNoEncontradoException(input.tenantId);
      }

      const { pago } = resultado;
      const tenant = resultado.tenant;
      if (resultado.estado === 'registrado' && antes.plan !== plan.codigo) {
        await this.moverModulosAlPlan(tenantId, plan, antes.plan ?? plan.codigo);
      }

      return {
        resultado: resultado.estado === 'registrado' ? 'registrado' : 'ya_estaba',
        pagoId: pago.id.toString(),
        tenantId: input.tenantId,
        plan: tenant?.plan.codigo ?? null,
        estado: tenant?.estado.codigo ?? null,
        pagadoHasta: tenant?.pagadoHasta?.toISOString() ?? null,
        periodoDesde: pago.periodoDesde.toISOString(),
        periodoHasta: pago.periodoHasta.toISOString(),
      };
    });
  }

  private periodoDe(
    periodo: PeriodoDelPago,
    pagadoHasta: Date | null,
    ahora: Date,
  ): { desde: Date; hasta: Date } {
    if ('meses' in periodo) {
      const desde = pagadoHasta !== null && pagadoHasta.getTime() > ahora.getTime() ? pagadoHasta : ahora;
      return { desde, hasta: sumarMeses(desde, periodo.meses) };
    }
    return { desde: periodo.desde, hasta: periodo.hasta };
  }

  /**
   * Los módulos siguen al plan pagado. Va DESPUÉS del pago y fuera de su
   * transacción: si esto falla, el negocio ya quedó pagado y vendiendo, que es
   * lo que no puede fallar. Queda en el log para ajustarlo a mano.
   */
  private async moverModulosAlPlan(tenantId: UniqueEntityId, plan: Plan, planAnterior: string): Promise<void> {
    try {
      const configuracion = await this.configuraciones.buscarPorTenantId(tenantId);
      if (configuracion === null) return;
      configuracion.ajustarModulosAlPlan(plan.codigo, planAnterior);
      await this.configuraciones.guardar(configuracion);
    } catch (error) {
      this.logger.error(
        `El pago del negocio ${tenantId.toString()} quedó registrado, pero no pudimos ajustar sus módulos al plan ${plan.codigo}`,
        error instanceof Error ? error.message : error,
      );
    }
  }
}
