import { uuidCanonico } from '@shared/domain/uuid-canonico';
import {
  LimiteDeUsuariosAlcanzadoException,
  LimiteDeUsuariosPorLocalAlcanzadoException,
  LocalNoDisponibleException,
  LocalObligatorioException,
} from '../../identidad.exceptions';
import { LocalesDelNegocioPort } from '../ports/locales-del-negocio.port';
import { PlanDelNegocioPort } from '../ports/plan-del-negocio.port';
import { UsuarioRepository } from '../../domain/repositories/usuario.repository';

/**
 * LA REGLA DEL LOCAL DE UNA PERSONA, en un solo lugar para el alta y la
 * corrección. Devuelve el local como se va a guardar (el id escrito de una
 * sola forma, o `null`).
 *
 * 1. Un local concreto tiene que ser de este negocio y estar abierto. Antes se
 *    guardaba cualquier valor, y un local cerrado o de otro negocio dejaba a la
 *    persona sin poder vender ni abrir caja.
 * 2. "Todos los locales" (`null`) es solo para administradores cuando hay más
 *    de un local abierto. Con uno solo no cambia nada (se le asume ese al
 *    entrar), y exigirlo obligaría a elegir algo que no tiene alternativa.
 *
 * Sin el puerto (tests que no hablan de locales) no se valida nada.
 */
export async function comprobarLocalParaPersona(
  locales: LocalesDelNegocioPort | undefined,
  args: { sucursalId: string | null; esAdmin: boolean },
): Promise<string | null> {
  if (args.sucursalId === null) {
    if (locales !== undefined && !args.esAdmin && (await locales.cuantosAbiertos()) > 1) {
      throw new LocalObligatorioException();
    }
    return null;
  }
  if (locales === undefined) return args.sucursalId;
  const estado = await locales.estado(args.sucursalId);
  if (estado !== 'abierto') {
    throw new LocalNoDisponibleException(estado);
  }
  return uuidCanonico(args.sucursalId);
}

/**
 * LOS OTROS LOCALES DE UNA PERSONA (24-10-2026): cada uno tiene que ser un
 * local abierto de este negocio, igual que el principal. Sin local principal
 * ("todos", el administrador) no hay otros. Devuelve la lista como se guarda:
 * cada id escrito de una sola forma, sin repetir y sin el principal.
 */
export async function comprobarOtrosLocales(
  locales: LocalesDelNegocioPort | undefined,
  principal: string | null,
  otros: readonly string[],
): Promise<string[]> {
  if (principal === null) return [];
  const limpios: string[] = [];
  for (const otro of otros) {
    const id = uuidCanonico(otro);
    if (id === null) throw new LocalNoDisponibleException('no-existe');
    if (id === uuidCanonico(principal) || limpios.includes(id)) continue;
    if (locales !== undefined) {
      const estado = await locales.estado(id);
      if (estado !== 'abierto') throw new LocalNoDisponibleException(estado);
    }
    limpios.push(id);
  }
  return limpios;
}

/**
 * LAS PERSONAS DEL PLAN SON TANTAS POR CADA LOCAL (24-10-2026). El tope del
 * negocio entero (tantas por cada local que vende) seguía igual, pero un local
 * podía quedarse con 13 y otro con 1. Ahora, al crear, reactivar o asignar a
 * alguien a un local, ese local no puede pasar de lo que el plan da por local.
 * Quien trabaja en varios cuenta en cada uno. El administrador sin local
 * ("todos") no ocupa el puesto de ningún local.
 *
 * `nuevos` son los locales a los que entra; los que ya tenía no se vuelven a
 * mirar (bajar el tope no saca a nadie).
 */
export async function comprobarCupoPorLocal(
  plan: PlanDelNegocioPort | undefined,
  usuarios: UsuarioRepository,
  nuevos: readonly string[],
  nombreDe?: (id: string) => Promise<string | null>,
): Promise<void> {
  if (plan === undefined || nuevos.length === 0) return;
  const tope = await plan.topeDeUsuarios();
  if (!Number.isFinite(tope.porLocal)) return;
  for (const local of nuevos) {
    if ((await usuarios.contarActivosEnLocal(local)) >= tope.porLocal) {
      throw new LimiteDeUsuariosPorLocalAlcanzadoException({
        porLocal: tope.porLocal,
        local: (await nombreDe?.(local)) ?? null,
        plan: tope.plan,
      });
    }
  }
}

/** El tope del negocio entero, igual que siempre: se usa al crear y al reactivar. */
export async function comprobarTopeDelNegocio(
  plan: PlanDelNegocioPort | undefined,
  usuarios: UsuarioRepository,
): Promise<void> {
  if (plan === undefined) return;
  const tope = await plan.topeDeUsuarios();
  if ((await usuarios.contarActivos()) >= tope.tope) {
    throw new LimiteDeUsuariosAlcanzadoException(tope);
  }
}
