import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Email } from '@shared/domain/value-objects/email.vo';
import { UsuarioRepository } from '../../domain/repositories/usuario.repository';
import { NombreUsuario } from '../../domain/value-objects/nombre-usuario.vo';
import { TokenAcceso } from '../../domain/value-objects/token-acceso.vo';
import { UsernameDuplicadoException, UsuarioNoEncontradoException } from '../../identidad.exceptions';
import { LocalesDelNegocioPort } from '../ports/locales-del-negocio.port';
import { PlanDelNegocioPort } from '../ports/plan-del-negocio.port';
import { NombresDeLocalesPort } from '../ports/nombres-de-locales.port';
import { comprobarCupoPorLocal, comprobarLocalParaPersona, comprobarOtrosLocales } from './local-para-persona';

/**
 * Corrige los datos de un usuario ya creado.
 *
 * Antes no existía: un usuario con el nombre mal escrito o el correo de otra
 * persona había que desactivarlo y crear uno nuevo, y las ventas que ya había
 * hecho quedaban a nombre de alguien marcado como "ya no trabaja acá".
 *
 * Convención de siempre: ausente = no se toca; `null` en el email lo saca.
 */
export interface CorregirUsuarioInput {
  id: string;
  nombre?: string;
  email?: string | null;
  /**
   * Su porcentaje de comisión sobre lo COBRADO. `null` la saca.
   *
   * Sobre lo cobrado y no sobre lo vendido: lo que quedó fiado todavía no es
   * plata de nadie.
   */
  comisionPorcentaje?: number | null;
  /** Con lo que entra al sistema. Único por tenant. */
  username?: string;
  /**
   * En qué local trabaja. `null` lo libera de todos, que es lo que corresponde
   * al admin: sin local fijo puede cambiar de sucursal y ver el consolidado.
   *
   * Ausente = no se toca, igual que el resto de los campos.
   */
  sucursalId?: string | null;
  /**
   * Los OTROS locales donde también trabaja, además de `sucursalId`
   * (24-10-2026). Ausente = no se tocan; `[]` = trabaja solo en el principal.
   */
  otrosLocales?: string[];
  /** Quien corrige (el de la sesión): el correo, el usuario y el local del dueño los cambia solo él. */
  actorId?: string | null;
}

export interface CorregirUsuarioOutput {
  /**
   * Si se le cortaron las sesiones (le cambiaron el local). Si el admin se lo
   * cambió a sí mismo, el controller le entrega una sesión nueva con esto.
   */
  sesionesCortadas: boolean;
  payload: TokenAcceso;
}

export class CorregirUsuarioUseCase {
  constructor(
    private readonly usuarios: UsuarioRepository,
    /**
     * Opcional para los tests que no hablan de locales. Sin él no se valida el
     * local, que es como funcionaba antes.
     */
    private readonly locales?: LocalesDelNegocioPort,
    /** El tope de personas por local (24-10-2026). Opcional para los tests de antes. */
    private readonly plan?: PlanDelNegocioPort,
    /** Para nombrar el local lleno en el mensaje. Opcional. */
    private readonly nombres?: NombresDeLocalesPort,
  ) {}

  async execute(input: CorregirUsuarioInput, ahora: Date = new Date()): Promise<CorregirUsuarioOutput> {
    const usuario = await this.usuarios.buscarPorId(UniqueEntityId.desde(input.id));
    if (usuario == null) {
      throw new UsuarioNoEncontradoException(input.id);
    }

    // LO DEL DUEÑO LO CAMBIA SOLO ÉL: con su correo se recupera la cuenta, y con
    // su usuario se entra. El nombre y la comisión sí los puede corregir otro.
    // Solo cuenta lo que de verdad cambia: la pantalla manda todos los campos.
    if (input.username !== undefined && input.username.trim().toLowerCase() !== usuario.username.valor.toLowerCase()) {
      usuario.protegerAlDueno(input.actorId, 'cambiar su usuario de entrada');
    }
    if (input.email !== undefined && (input.email ?? '').trim().toLowerCase() !== (usuario.email?.valor ?? '').toLowerCase()) {
      usuario.protegerAlDueno(input.actorId, 'cambiar su correo');
    }
    if (input.sucursalId !== undefined && input.sucursalId !== usuario.sucursalId) {
      usuario.protegerAlDueno(input.actorId, 'cambiar el local donde trabaja');
    }
    if (input.otrosLocales !== undefined && !mismosLocales(input.otrosLocales, usuario.otrosLocales)) {
      usuario.protegerAlDueno(input.actorId, 'cambiar los locales donde trabaja');
    }

    // El username primero: es lo único que puede chocar con OTRO usuario, y si
    // va a fallar tiene que fallar antes de tocar el resto.
    if (input.username !== undefined) {
      const username = NombreUsuario.crear(input.username);
      const otro = await this.usuarios.buscarPorUsername(username);
      if (otro != null && !otro.id.equals(usuario.id)) {
        throw new UsernameDuplicadoException(username.valor);
      }
      usuario.cambiarUsername(username);
    }

    // El local también antes de tocar nada: un local de otro negocio, uno
    // cerrado o "todos" para quien no es administrador tienen que fallar sin
    // dejar el nombre corregido a medias.
    let sesionesCortadas = false;
    if (input.sucursalId !== undefined || input.otrosLocales !== undefined) {
      const sucursalId =
        input.sucursalId !== undefined
          ? await comprobarLocalParaPersona(this.locales, { sucursalId: input.sucursalId, esAdmin: usuario.esAdmin })
          : usuario.sucursalId;
      // Sin la lista, sus otros locales siguen (la pantalla de antes manda solo
      // el principal).
      const otros = await comprobarOtrosLocales(this.locales, sucursalId, input.otrosLocales ?? usuario.otrosLocales);
      // EL TOPE ES POR LOCAL (24-10-2026): cada local al que entra no puede
      // pasar de lo que el plan da por local. Los que ya tenía no se miran.
      if (usuario.activo && sucursalId !== null) {
        const nuevos = [sucursalId, ...otros].filter((l) => !usuario.locales.includes(l));
        await comprobarCupoPorLocal(this.plan, this.usuarios, nuevos, async (id) =>
          (await this.nombres?.nombresDe([id]))?.get(id) ?? null,
        );
      }
      sesionesCortadas = usuario.asignarLocales(sucursalId, otros, ahora).cortadas;
    }

    usuario.corregir({
      nombre: input.nombre,
      comisionPorcentaje: input.comisionPorcentaje,
      email:
        input.email === undefined
          ? undefined
          : input.email === null || input.email.trim() === ''
            ? null
            : Email.crear(input.email),
    });

    await this.usuarios.guardar(usuario);
    return {
      sesionesCortadas,
      payload: TokenAcceso.crear({
        usuarioId: usuario.id.toString(),
        tenantId: '',
        esAdmin: usuario.esAdmin,
        modulos: usuario.modulosPermitidos.map((m) => m.clave),
        sucursalId: usuario.sucursalId,
        locales: usuario.locales,
      }),
    };
  }
}

/** Los mismos locales, sin importar cómo vengan escritos ni en qué orden. */
function mismosLocales(a: readonly string[], b: readonly string[]): boolean {
  const norm = (l: readonly string[]) => [...new Set(l.map((x) => x.toLowerCase()))].sort().join(',');
  return norm(a) === norm(b);
}
