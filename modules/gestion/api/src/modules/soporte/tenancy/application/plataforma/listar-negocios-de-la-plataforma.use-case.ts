import { EstadoTenant, CodigoEstadoTenant } from '../../domain/value-objects/estado-tenant.vo';
import { AvisoDelPlan, DIAS_DE_GRACIA_DE_LO_PAGADO, DIAS_HASTA_LA_PAUSA } from '../../domain/vigencia-del-plan';
import { CobroDelPlanPort, SuscripcionDelNegocio } from '../ports/cobro-del-plan.port';
import { vigenciaDelNegocio } from '../plan/vigencia-del-negocio';
import { Adicionales, SIN_ADICIONALES } from '../../domain/value-objects/adicionales';
import { NegociosDeLaPlataformaPort } from '../ports/negocios-de-la-plataforma.port';

/** Una fila de `GET /plataforma/negocios` (O4-RF3). Es contrato con el front. */
export interface NegocioEnLaConsola {
  id: string;
  nombre: string;
  subdominio: string;
  rubro: string;
  plan: string;
  estado: CodigoEstadoTenant;
  /** ISO. */
  creadoEl: string;
  pruebaHasta: string | null;
  pagadoHasta: string | null;
  productos: number;
  ventas: number;
  ultimaVenta: string | null;
  correoDueno: string | null;
  correoConfirmado: boolean;
  suscripcion: SuscripcionDelNegocio | null;
  /** Lo mismo que ve el negocio en `GET /tenants/mi-plan`, para filtrar "por vencer" y "vencidos". */
  aviso: AvisoDelPlan | null;
  diasRestantes: number | null;
  /**
   * EL ÚLTIMO COBRO QUE SÍ SALIÓ (ISO). Con `cubreHasta` la consola sabe desde
   * cuándo un negocio con la tarjeta rechazada dejó de pagar.
   */
  ultimoCobro: { fecha: string; monto: number; plan: string; cubreHasta: string } | null;
  /** Hasta cuándo puede seguir vendiendo sin pagar: lo que vence más la gracia (ISO). */
  graciaHasta: string | null;
  /** Lo que tiene sumado al plan hoy (29-11-2026, #157): la consola los enciende a mano. */
  adicionales: Adicionales;
}

/**
 * La lista de negocios de la consola, del más nuevo al más viejo, con el mismo
 * aviso que ve cada negocio (la regla es una sola: `vigenciaDelPlan`).
 */
export class ListarNegociosDeLaPlataformaUseCase {
  constructor(
    private readonly negocios: NegociosDeLaPlataformaPort,
    private readonly cobro: CobroDelPlanPort,
    private readonly diasDeGracia: () => number,
    /** Días de gracia de lo pagado (02-11-2026). */
    private readonly diasDeGraciaDeLoPagado: () => number = () => DIAS_DE_GRACIA_DE_LO_PAGADO,
    private readonly diasHastaLaPausa: () => number = () => DIAS_HASTA_LA_PAUSA,
    /**
     * Los días que se suman mientras la pasarela reintenta (#158): la consola
     * no los contaba y mostraba otra gracia que la que ve el negocio.
     */
    private readonly diasExtraConReintento: () => number = () => 0,
  ) {}

  async execute(ahora: Date = new Date()): Promise<NegocioEnLaConsola[]> {
    const fichas = await this.negocios.listarCruzandoNegocios();
    const dias = {
      prueba: this.diasDeGracia(),
      loPagado: this.diasDeGraciaDeLoPagado(),
      extraConReintento: this.diasExtraConReintento(),
      hastaLaPausa: this.diasHastaLaPausa(),
    };
    return Promise.all(
      fichas.map(async (ficha) => {
        const { suscripcion } = await this.cobro.consultar(ficha.id);
        const estado = EstadoTenant.desdeCodigo(ficha.estado);
        // La misma cuenta que "Mi plan" (`vigenciaDelNegocio`): las dos fechas calzan.
        const vigencia = vigenciaDelNegocio(
          { estado, trialHasta: ficha.trialHasta, pagadoHasta: ficha.pagadoHasta },
          suscripcion,
          dias,
          ahora,
        );
        return {
          id: ficha.id,
          nombre: ficha.nombre,
          subdominio: ficha.subdominio,
          rubro: ficha.rubro,
          plan: ficha.plan,
          estado: ficha.estado,
          creadoEl: ficha.creadoEl.toISOString(),
          pruebaHasta: estado.esActivo() ? null : (ficha.trialHasta?.toISOString() ?? null),
          pagadoHasta: ficha.pagadoHasta?.toISOString() ?? null,
          productos: ficha.productos,
          ventas: ficha.ventas,
          ultimaVenta: ficha.ultimaVenta?.toISOString() ?? null,
          correoDueno: ficha.correoDueno,
          correoConfirmado: ficha.correoConfirmado,
          suscripcion,
          aviso: vigencia.aviso,
          diasRestantes: vigencia.diasRestantes,
          ultimoCobro:
            ficha.ultimoCobro === null
              ? null
              : {
                  fecha: ficha.ultimoCobro.fecha.toISOString(),
                  monto: ficha.ultimoCobro.monto,
                  plan: ficha.ultimoCobro.plan,
                  cubreHasta: ficha.ultimoCobro.cubreHasta.toISOString(),
                },
          graciaHasta: vigencia.graciaHasta?.toISOString() ?? null,
          adicionales: { ...(ficha.adicionales ?? SIN_ADICIONALES) },
        };
      }),
    );
  }
}
