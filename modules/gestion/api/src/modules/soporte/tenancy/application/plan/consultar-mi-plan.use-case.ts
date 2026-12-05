import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Tenant } from '../../domain/entities/tenant.entity';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import { CodigoPlan } from '../../domain/value-objects/plan.vo';
import { CodigoEstadoTenant } from '../../domain/value-objects/estado-tenant.vo';
import { AvisoDelPlan, DIAS_DE_GRACIA_DE_LO_PAGADO, DIAS_HASTA_LA_PAUSA } from '../../domain/vigencia-del-plan';
import { vigenciaDelNegocio } from './vigencia-del-negocio';
import { TenantNoEncontradoException } from '../../tenancy.exceptions';
import { CobroDelPlanPort, ModoDePasarela, SuscripcionDelNegocio } from '../ports/cobro-del-plan.port';
import { PRECIOS_ANUALES_POR_PLAN, PRECIOS_POR_PLAN, PlanEnVenta, finDelMesGratis } from './precios-por-plan';

/** Lo que responde `GET /tenants/mi-plan` (O2-RF6). Es contrato con el front. */
export interface MiPlan {
  plan: CodigoPlan;
  estado: CodigoEstadoTenant;
  /** ISO. Hasta cuándo va (o fue) la prueba; `null` si está activo. */
  pruebaHasta: string | null;
  /** ISO. Hasta cuándo cubre lo pagado; `null` si nunca pagó por acá. */
  pagadoHasta: string | null;
  /** ISO. Hasta cuándo puede vender sin pagar; `null` si no vence. */
  graciaHasta: string | null;
  /** ISO. Desde cuándo, sin pagar, solo puede vender; `null` en prueba o si no vence. */
  pausaDesde: string | null;
  /** Días de calendario hasta `pruebaHasta` o `pagadoHasta` (0 = hoy, negativo = ya pasó). */
  diasRestantes: number | null;
  puedeOperar: boolean;
  /** Puede vender, emitir y cobrar, pero lo demás espera el pago. */
  soloVender: boolean;
  aviso: AvisoDelPlan | null;
  /**
   * Los planes que se venden hoy, con su precio: `{ inicio, pyme }`. Un negocio
   * en un plan retirado (Pro) lo ve en `plan`, pero acá no aparece: no se elige.
   */
  precios: Record<PlanEnVenta, number>;
  /** Lo mismo pagado por año: `{ inicio, pyme }`, diez meses por doce. */
  preciosAnuales: Record<PlanEnVenta, number>;
  /**
   * ISO. Si hoy pagara por año, hasta cuándo le tocaría el mes gratis, o sea el
   * día de su primer cobro. `null` si no le toca: ya activó un plan alguna vez,
   * o ya lo usó.
   */
  mesGratisDelAnualHasta: string | null;
  pasarela: ModoDePasarela;
  suscripcion: SuscripcionDelNegocio | null;
}

/**
 * EL PLAN DEL NEGOCIO EN UNA CONSULTA LIVIANA: qué tiene, hasta cuándo, si
 * puede vender y qué aviso mostrar arriba de todo.
 *
 * La consulta TODO usuario del negocio (el aviso lo ve también el cajero), por
 * eso no pide módulo. Y no revela nada que el negocio no sepa de sí mismo.
 */
export class ConsultarMiPlanUseCase {
  constructor(
    private readonly tenants: TenantRepository,
    private readonly cobro: CobroDelPlanPort,
    /** Se lee en cada consulta: cambiar la variable no pide reiniciar. */
    private readonly diasDeGracia: () => number,
    /** Los días que se suman mientras la pasarela reintenta (19-10-2026). */
    private readonly diasExtraConReintento: () => number = () => 0,
    /** Días de gracia de lo pagado y desde cuándo solo se vende (02-11-2026). */
    private readonly diasDeGraciaDeLoPagado: () => number = () => DIAS_DE_GRACIA_DE_LO_PAGADO,
    private readonly diasHastaLaPausa: () => number = () => DIAS_HASTA_LA_PAUSA,
  ) {}

  async execute(tenantId: string, ahora: Date = new Date()): Promise<MiPlan> {
    const tenant = await this.tenants.buscarPorId(UniqueEntityId.desde(tenantId));
    if (tenant === null) {
      throw new TenantNoEncontradoException(tenantId);
    }
    const { pasarela, suscripcion } = await this.cobro.consultar(tenantId);
    // La misma cuenta que la consola de la plataforma (#158).
    const vigencia = vigenciaDelNegocio(
      { estado: tenant.estado, trialHasta: tenant.trialHasta, pagadoHasta: tenant.pagadoHasta },
      suscripcion,
      {
        prueba: this.diasDeGracia(),
        loPagado: this.diasDeGraciaDeLoPagado(),
        extraConReintento: this.diasExtraConReintento(),
        hastaLaPausa: this.diasHastaLaPausa(),
      },
      ahora,
    );

    return {
      plan: tenant.plan.codigo,
      estado: tenant.estado.codigo,
      // Activo, la fecha de prueba ya no dice nada (en una activación antigua
      // es una fecha vieja que no cuenta, D6). Vencido por la prueba, sí.
      pruebaHasta: tenant.estado.esActivo() ? null : (tenant.trialHasta?.toISOString() ?? null),
      pagadoHasta: tenant.pagadoHasta?.toISOString() ?? null,
      graciaHasta: vigencia.graciaHasta?.toISOString() ?? null,
      pausaDesde: vigencia.pausaDesde?.toISOString() ?? null,
      diasRestantes: vigencia.diasRestantes,
      puedeOperar: vigencia.puedeOperar,
      soloVender: vigencia.soloVender,
      aviso: vigencia.aviso,
      precios: { ...PRECIOS_POR_PLAN },
      preciosAnuales: { ...PRECIOS_ANUALES_POR_PLAN },
      mesGratisDelAnualHasta: this.mesGratisDelAnualHasta(tenant, suscripcion, ahora),
      pasarela,
      suscripcion,
    };
  }

  /**
   * El mes gratis del anual es para el que nunca activó un plan (está probando,
   * o se le venció la prueba sin pagar) y una sola vez. Con la suscripción ya
   * cobrando no hay nada que ofrecer.
   */
  private mesGratisDelAnualHasta(tenant: Tenant, suscripcion: SuscripcionDelNegocio | null, ahora: Date): string | null {
    const nuncaActivo = tenant.estado.esTrial() || (tenant.estado.esSoloLectura() && tenant.pagadoHasta === null);
    if (!nuncaActivo || suscripcion?.mesGratisHasta) return null;
    if (suscripcion?.estado === 'activa' || suscripcion?.estado === 'con_problemas') return null;
    return finDelMesGratis(tenant.trialHasta, ahora).toISOString();
  }
}
