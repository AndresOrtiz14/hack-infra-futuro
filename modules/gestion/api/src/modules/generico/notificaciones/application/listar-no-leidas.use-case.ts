import { Notificacion } from '../domain/entities/notificacion.entity';
import { AlcanceDelLector, lectorDesde } from './lector-de-avisos';
import { NotificacionRepository } from '../domain/repositories/notificacion.repository';
import { PruebaDelNegocioPort } from './ports/prueba-del-negocio.port';

export interface ListarNoLeidasInput extends AlcanceDelLector {
  usuarioId: string;
}

/**
 * CUÁNTOS AVISOS TRAE LA CAMPANA DE UNA VEZ (29-11-2026, #146). Los traía
 * todos: un negocio con cientos sin leer los bajaba enteros cada vez que la
 * campana preguntaba, y la pantalla no los puede mostrar todos igual.
 */
export const AVISOS_POR_VEZ = 50;
/** Lo más que se pide de una vez con "ver más". */
export const MAXIMO_DE_AVISOS_POR_VEZ = 200;

export interface PaginaDeAvisosInput extends ListarNoLeidasInput {
  /** Cuántos, de 1 a `MAXIMO_DE_AVISOS_POR_VEZ`. Por defecto `AVISOS_POR_VEZ`. */
  limite?: number;
  /** Cuántos de los más nuevos se saltan. Por defecto 0. */
  saltar?: number;
}

/** Lo que responde `GET /notificaciones/pagina`: los más nuevos, y cuántos hay sin leer en total. */
export interface PaginaDeAvisos {
  avisos: NotificacionDTO[];
  total: number;
}

export interface NotificacionDTO {
  id: string;
  tipo: string;
  titulo: string;
  mensaje: string;
  esParaTodoElTenant: boolean;
  /** El local del aviso; null = de todo el negocio. */
  sucursalId: string | null;
  occurredOn: Date;
}

export class ListarNoLeidasUseCase {
  constructor(
    private readonly notificaciones: NotificacionRepository,
    /** Opcional para no obligar a cada test a nombrarlo; sin él no se esconde nada. */
    private readonly prueba?: PruebaDelNegocioPort,
  ) {}

  /**
   * `GET /notificaciones`, la de siempre: la lista sola, para el front de
   * antes. Desde el 29-11-2026 trae las `AVISOS_POR_VEZ` más nuevas y no todas.
   */
  async execute(input: ListarNoLeidasInput): Promise<NotificacionDTO[]> {
    return (await this.pagina(input)).avisos;
  }

  /** Las más nuevas, con tope, y cuántas hay sin leer en total. */
  async pagina(input: PaginaDeAvisosInput): Promise<PaginaDeAvisos> {
    const limite = Math.min(Math.max(Math.trunc(input.limite ?? AVISOS_POR_VEZ), 1), MAXIMO_DE_AVISOS_POR_VEZ);
    const saltar = Math.max(Math.trunc(input.saltar ?? 0), 0);
    const { avisos, total } = await this.notificaciones.paginaDeNoLeidasPara(lectorDesde(input), { limite, saltar });
    const visibles = await this.sinAvisosDePruebaVencidos(avisos);
    return {
      avisos: visibles.map((n) => ({
        id: n.id.toString(),
        tipo: n.tipo.codigo,
        titulo: n.titulo,
        mensaje: n.mensaje,
        esParaTodoElTenant: n.esParaTodoElTenant,
        sucursalId: n.sucursalId,
        occurredOn: n.occurredOn,
      })),
      // El fin de prueba que se esconde tampoco se cuenta: si no, la campana
      // diría "1 sin leer" y no mostraría ninguno.
      total: total - (avisos.length - visibles.length),
    };
  }

  /**
   * "SE TERMINÓ TU PRUEBA GRATIS" SOLO MIENTRAS SIGA SIENDO CIERTO.
   *
   * El aviso se queda sin leer hasta que alguien lo marca, y entretanto el
   * negocio pudo pagar o la plataforma activarlo a mano: a sanandres, activo en
   * plan Pyme, le seguía apareciendo el aviso guardado el día que le venció la
   * prueba. Se esconde al mostrarlo, sin borrarlo ni tocar la base, y así
   * vale también para lo que ya estaba guardado.
   *
   * Ese aviso se reconoce porque su referencia es el propio negocio
   * (`OnTrialVencidoHandler`); los de "te quedan N días" llevan otra. Solo se
   * pregunta por el negocio cuando hay uno de esos en la lista: la campana
   * pregunta seguido y casi nunca lo tiene.
   */
  private async sinAvisosDePruebaVencidos(avisos: Notificacion[]): Promise<Notificacion[]> {
    const esFinDePrueba = (n: Notificacion) =>
      n.tipo.codigo === 'trial_por_vencer' && n.referenciaId === n.tenantId.toString();
    if (this.prueba === undefined || !avisos.some(esFinDePrueba)) return avisos;
    const vigentes = new Map<string, boolean>();
    const resultado: Notificacion[] = [];
    for (const n of avisos) {
      if (esFinDePrueba(n)) {
        const tenantId = n.tenantId.toString();
        if (!vigentes.has(tenantId)) {
          vigentes.set(tenantId, await this.prueba.quedoSinPlanPorLaPrueba(tenantId));
        }
        if (!vigentes.get(tenantId)) continue;
      }
      resultado.push(n);
    }
    return resultado;
  }
}
