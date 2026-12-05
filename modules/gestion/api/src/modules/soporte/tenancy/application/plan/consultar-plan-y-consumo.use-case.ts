import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import { TenantNoEncontradoException } from '../../tenancy.exceptions';
import { Adicionales } from '../../domain/value-objects/adicionales';
import { limitesDe } from '../sucursal/limites-por-plan';
import { PRECIOS_ADICIONALES, montoMensualDeAdicionales, planQueSigue } from './precios-por-plan';

/** Un tope y cuánto se lleva usado. `tope: null` es "sin tope". */
export interface UsoContraTope {
  usado: number;
  tope: number | null;
}

export interface PlanYConsumo {
  plan: string;
  /** El plan que sigue, o `null` si ya está en el más alto. */
  planQueSigue: string | null;
  usuarios: UsoContraTope;
  /** Ya no hay tope por local: siempre `null`. Se quita cuando el front deje de leerlo. */
  usuariosPorLocal: number | null;
  /** Los locales abiertos que vendieron en los últimos 30 días. */
  localesQueVenden: number;
  locales: UsoContraTope;
  /** Lo que el negocio sumó al plan y tiene vigente hoy, y lo que le cuesta al mes. */
  adicionales: Adicionales;
  /** Lo que queda cuando baje lo que sacó, y desde cuándo. `null` si no hay baja programada. */
  adicionalesProximos: Adicionales | null;
  adicionalesBajanEl: string | null;
  montoMensualDeAdicionales: number;
  preciosAdicionales: typeof PRECIOS_ADICIONALES;
  /** Los documentos no tienen tope en ningún plan; se muestran para que el dueño vea su volumen. */
  documentosDelMes: number;
  /**
   * Si todavía está probando. Mientras dure, el dueño puede moverse entre
   * planes solo: no se le está cobrando nada, así que no hay nada que negociar.
   */
  enPrueba: boolean;
  /** Cuándo se le termina la prueba, o `null` si ya contrató. */
  pruebaHasta: string | null;
}

/** Lo que consulta el consumo, sin que este caso de uso sepa de SQL. */
export interface ConsumoDelNegocioPort {
  consultar(): Promise<{
    usuariosActivos: number;
    localesAbiertos: number;
    localesQueVenden: number;
    documentosDelMes: number;
  }>;
}

/**
 * Qué plan tiene el negocio y cuánto lleva usado de lo que ese plan le da.
 *
 * POR QUÉ: un tope que el cliente descubre chocando es una mala noticia en el
 * peor momento. Verlo venir convierte el mismo límite en una conversación sobre
 * cambiar de plan.
 *
 * `Infinity` se traduce a `null` en la salida a propósito: `JSON.stringify`
 * convierte `Infinity` en `null` de todas formas, pero por accidente. Hacerlo
 * explícito deja el contrato dicho en vez de heredado de una rareza del
 * serializador.
 */
export class ConsultarPlanYConsumoUseCase {
  constructor(
    private readonly tenants: TenantRepository,
    private readonly consumo: ConsumoDelNegocioPort,
  ) {}

  async execute(tenantId: string, ahora: Date = new Date()): Promise<PlanYConsumo> {
    const tenant = await this.tenants.buscarPorId(UniqueEntityId.desde(tenantId));
    if (tenant === null) {
      throw new TenantNoEncontradoException(tenantId);
    }
    const codigo = tenant.plan.codigo;
    const adicionales = tenant.adicionalesEl(ahora);
    const baja = tenant.bajaDeAdicionalesPendienteEl(ahora);
    const limites = limitesDe(codigo, adicionales);
    const uso = await this.consumo.consultar();
    const tope = (n: number) => (n === Infinity ? null : n);
    return {
      plan: codigo,
      planQueSigue: planQueSigue(codigo),
      usuarios: { usado: uso.usuariosActivos, tope: tope(limites.usuarios) },
      usuariosPorLocal: null,
      localesQueVenden: uso.localesQueVenden,
      locales: { usado: uso.localesAbiertos, tope: tope(limites.sucursales) },
      adicionales: { ...adicionales },
      adicionalesProximos: baja === null ? null : { ...baja.proximos },
      adicionalesBajanEl: baja?.bajanEl.toISOString() ?? null,
      montoMensualDeAdicionales: montoMensualDeAdicionales(adicionales),
      preciosAdicionales: PRECIOS_ADICIONALES,
      documentosDelMes: uso.documentosDelMes,
      enPrueba: tenant.estaEnPrueba(),
      pruebaHasta: tenant.trialHasta?.toISOString() ?? null,
    };
  }
}
