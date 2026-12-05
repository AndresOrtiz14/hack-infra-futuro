import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import {
  CATALOGO_MODULOS,
  GRUPOS_MODULO,
  NOMBRE_GRUPO,
  planAlcanza,
  type GrupoModulo,
} from '@shared/domain/catalogo-modulos';
import { ConfiguracionTenantRepository } from '../../domain/repositories/configuracion-tenant.repository';
import { TenantRepository } from '../../domain/repositories/tenant.repository';
import { TenantNoEncontradoException } from '../../tenancy.exceptions';

export interface ModuloParaElCliente {
  clave: string;
  nombre: string;
  descripcion: string;
  activo: boolean;
  /** `false` cuando el plan contratado no lo incluye: se ve, pero no se puede encender. */
  disponible: boolean;
  /** El plan que sí lo trae, cuando no está disponible. */
  planQueLoTrae: string | null;
  /** `false` para los que el sistema no puede funcionar sin ellos. */
  apagable: boolean;
  requiere: readonly string[];
  /**
   * Dónde aparece cuando no abre un ítem propio del menú, para decírselo en la
   * misma tarjeta: el que enciende Recetas y no ve nada nuevo en el menú cree
   * que el sistema no le hizo caso. `null` cuando sí abre su propio ítem.
   */
  dondeSeVe: string | null;
}

/**
 * Un grupo de la pantalla de módulos. El campo se sigue llamando `categoria`
 * para que el front de antes lo siga dibujando: desde el 24-10-2026 trae los
 * siete grupos por tarea del día (`GRUPOS_MODULO`), no los rubros.
 */
export interface CategoriaConModulos {
  categoria: GrupoModulo;
  nombre: string;
  modulos: ModuloParaElCliente[];
}

const NOMBRE_PLAN: Record<string, string> = { inicio: 'Inicio', pyme: 'Pyme', pro: 'Pro' };

/**
 * El catálogo de módulos, agrupado por los siete grupos del día, en su orden,
 * con lo que este negocio tiene encendido y lo que su plan le permite encender.
 *
 * Los grupos VACÍOS no se devuelven: un título sin nada adentro parece un
 * error.
 *
 * Por la misma razón NO se devuelve lo que está en construcción (ver
 * `enConstruccion` en el catálogo): un interruptor que al encenderlo no cambia
 * nada es peor que no tenerlo. La única excepción es el negocio que YA lo tiene
 * encendido: lo sigue viendo activo, no lo pierde, y por verlo acá es que puede
 * apagarlo cuando quiera (el PUT manda de vuelta lo que esta pantalla muestra).
 */
export class ConsultarModulosUseCase {
  constructor(
    private readonly configuraciones: ConfiguracionTenantRepository,
    private readonly tenants: TenantRepository,
  ) {}

  async execute(tenantId: string): Promise<CategoriaConModulos[]> {
    const id = UniqueEntityId.desde(tenantId);
    const tenant = await this.tenants.buscarPorId(id);
    if (tenant === null) {
      throw new TenantNoEncontradoException(tenantId);
    }
    const configuracion = await this.configuraciones.buscarPorTenantId(id);
    const activos = new Set(configuracion?.modulosActivos ?? []);
    const plan = tenant.plan.codigo;

    const porGrupo = new Map<GrupoModulo, ModuloParaElCliente[]>();
    for (const modulo of CATALOGO_MODULOS) {
      // Lo que está a medio construir no se ofrece, SALVO que este negocio ya
      // lo tenga encendido: esconderle un módulo que tiene funcionando lo
      // dejaría sin poder verlo ni apagarlo, y esconder no es apagar. Esta
      // excepción es además la que hace que el PUT lo reciba de vuelta cuando
      // lo deja prendido: el agregado ya no lo conserva a la fuerza.
      if (modulo.enConstruccion === true && !activos.has(modulo.clave)) continue;
      const disponible = planAlcanza(plan, modulo.planMinimo);
      const item: ModuloParaElCliente = {
        clave: modulo.clave,
        nombre: modulo.nombre,
        descripcion: modulo.descripcion,
        // Lo que no se apaga cuenta como encendido aunque no esté guardado;
        // y lo que el plan no trae, como apagado aunque haya quedado guardado
        // de cuando el negocio tenía un plan más grande.
        activo: disponible && (activos.has(modulo.clave) || !modulo.apagable),
        disponible,
        planQueLoTrae: disponible ? null : (NOMBRE_PLAN[modulo.planMinimo] ?? modulo.planMinimo),
        apagable: modulo.apagable,
        requiere: modulo.requiere,
        // `null` y no `undefined`: así el campo viaja siempre en el JSON y el
        // front no tiene que adivinar si el back es viejo o si el módulo abre
        // su propia pantalla.
        dondeSeVe: modulo.dondeSeVe ?? null,
      };
      porGrupo.set(modulo.grupo, [...(porGrupo.get(modulo.grupo) ?? []), item]);
    }

    return GRUPOS_MODULO.filter((grupo) => porGrupo.has(grupo)).map((grupo) => ({
      categoria: grupo,
      nombre: NOMBRE_GRUPO[grupo],
      modulos: porGrupo.get(grupo) ?? [],
    }));
  }
}
