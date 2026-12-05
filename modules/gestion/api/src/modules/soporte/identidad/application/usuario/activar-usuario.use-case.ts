import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { UsuarioRepository } from '../../domain/repositories/usuario.repository';
import { UsuarioNoEncontradoException } from '../../identidad.exceptions';
import { NombresDeLocalesPort } from '../ports/nombres-de-locales.port';
import { comprobarCupoPorLocal, comprobarTopeDelNegocio } from './local-para-persona';
import { LocalesDelNegocioPort } from '../ports/locales-del-negocio.port';
import { PlanDelNegocioPort } from '../ports/plan-del-negocio.port';

export interface ActivarUsuarioInput {
  id: string;
}

export class ActivarUsuarioUseCase {
  constructor(
    private readonly usuarios: UsuarioRepository,
    private readonly publisher: EventPublisher,
    /** Opcional para los tests que no hablan de locales: sin él no se revisa el local. */
    private readonly locales?: LocalesDelNegocioPort,
    /**
     * El tope de personas del plan (19-10-2026). Sin esto, desactivar a alguien
     * y crear a otro en su puesto, y después reactivar al primero, dejaba al
     * negocio con más personas de las que su plan trae. Opcional por lo mismo
     * que `locales`.
     */
    private readonly plan?: PlanDelNegocioPort,
    /** Para nombrar el local lleno en el mensaje (24-10-2026). Opcional. */
    private readonly nombres?: NombresDeLocalesPort,
  ) {}

  async execute(input: ActivarUsuarioInput, ahora: Date = new Date()): Promise<void> {
    const usuario = await this.usuarios.buscarPorId(UniqueEntityId.desde(input.id));
    if (usuario == null) {
      throw new UsuarioNoEncontradoException(input.id);
    }
    // Volver a activar a alguien ocupa un puesto, igual que crear a alguien:
    // mismo tope y mismo mensaje que `RegistrarUsuarioUseCase`. Antes de
    // tocar al usuario, para no dejarlo a medio activar si no hay lugar.
    if (!usuario.activo) {
      await comprobarTopeDelNegocio(this.plan, this.usuarios);
    }
    usuario.activar(ahora); // lanza si ya estaba activo, y corta las sesiones de antes
    // SI SU LOCAL SE CERRÓ MIENTRAS ESTABA DESACTIVADA, se la suelta de él.
    // Cerrar un local solo mira a las personas activas (las que se fueron no
    // traban nada), así que quien vuelve puede traer un local que ya no opera:
    // atada ahí no podría vender. Sin local, entra a la casa matriz y la
    // pantalla de Usuarios le pide al administrador que le asigne uno.
    if (this.locales !== undefined && usuario.sucursalId !== null) {
      if ((await this.locales.estado(usuario.sucursalId)) !== 'abierto') {
        usuario.asignarSucursal(null, new Date());
      } else {
        // Y de los otros locales que se cerraron mientras tanto (24-10-2026).
        const abiertos: string[] = [];
        for (const otro of usuario.otrosLocales) {
          if ((await this.locales.estado(otro)) === 'abierto') abiertos.push(otro);
        }
        usuario.asignarLocales(usuario.sucursalId, abiertos, new Date());
      }
    }
    // VOLVER OCUPA UN PUESTO EN CADA LOCAL DONDE TRABAJA (24-10-2026): el
    // tope del plan es por local. Se mira con los locales que le quedaron.
    await comprobarCupoPorLocal(this.plan, this.usuarios, usuario.locales, async (id) =>
      (await this.nombres?.nombresDe([id]))?.get(id) ?? null,
    );
    await this.usuarios.guardar(usuario);
    await this.publisher.publish(usuario.pullDomainEvents());
  }
}
