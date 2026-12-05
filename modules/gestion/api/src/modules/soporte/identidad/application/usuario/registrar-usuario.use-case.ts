import { Email } from '@shared/domain/value-objects/email.vo';
import { EventPublisher } from '@shared/application/event-publisher';
import { Usuario } from '../../domain/entities/usuario.entity';
import { NombreUsuario } from '../../domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '../../domain/value-objects/password-hash.vo';
import { ModuloSistema } from '../../domain/value-objects/modulo-sistema.vo';
import { UsuarioRepository } from '../../domain/repositories/usuario.repository';
import { UsernameDuplicadoException } from '../../identidad.exceptions';
import { PlanDelNegocioPort } from '../ports/plan-del-negocio.port';
import { LocalesDelNegocioPort } from '../ports/locales-del-negocio.port';
import { NombresDeLocalesPort } from '../ports/nombres-de-locales.port';
import {
  comprobarCupoPorLocal,
  comprobarLocalParaPersona,
  comprobarOtrosLocales,
  comprobarTopeDelNegocio,
} from './local-para-persona';

export interface RegistrarUsuarioInput {
  username: string;
  /** Hash ya calculado por el adaptador de hashing del borde (no plaintext). */
  passwordHash: string;
  nombre?: string;
  email?: string | null;
  esAdmin?: boolean;
  /** Claves de módulo: 'ventas', 'dashboard', etc. */
  modulos?: string[];
  /**
   * En qué local trabaja. `null` o ausente = todos, que con más de un local
   * abierto es solo para administradores (ver `comprobarLocalParaPersona`).
   */
  sucursalId?: string | null;
  /** Los otros locales donde también trabaja, además de `sucursalId` (24-10-2026). */
  otrosLocales?: string[];
}

export interface RegistrarUsuarioOutput {
  id: string;
}

export class RegistrarUsuarioUseCase {
  constructor(
    private readonly usuarios: UsuarioRepository,
    private readonly publisher: EventPublisher,
    /**
     * Opcional a propósito: el alta del admin inicial de un tenant recién
     * creado corre sin él, y ahí no hay tope que aplicar porque todavía no hay
     * nadie. Los tests que no hablan de planes tampoco tienen que armarlo.
     */
    private readonly plan?: PlanDelNegocioPort,
    /** Opcional por lo mismo: el admin inicial y los tests que no hablan de locales. */
    private readonly locales?: LocalesDelNegocioPort,
    /** Para nombrar el local lleno en el mensaje. Opcional: sin él se dice "ese local". */
    private readonly nombres?: NombresDeLocalesPort,
  ) {}

  async execute(input: RegistrarUsuarioInput): Promise<RegistrarUsuarioOutput> {
    const username = NombreUsuario.crear(input.username);
    if ((await this.usuarios.buscarPorUsername(username)) != null) {
      throw new UsernameDuplicadoException(username.valor);
    }
    await this.comprobarTopeDelPlan();
    const sucursalId = await comprobarLocalParaPersona(this.locales, {
      sucursalId: input.sucursalId ?? null,
      esAdmin: input.esAdmin ?? false,
    });
    const otrosLocales = await comprobarOtrosLocales(this.locales, sucursalId, input.otrosLocales ?? []);
    // Y el de cada local donde va a trabajar (24-10-2026).
    await comprobarCupoPorLocal(
      this.plan,
      this.usuarios,
      sucursalId === null ? [] : [sucursalId, ...otrosLocales],
      this.nombreDelLocal,
    );
    const usuario = Usuario.crear({
      username,
      passwordHash: PasswordHash.crear(input.passwordHash),
      nombre: input.nombre,
      email: input.email ? Email.crear(input.email) : null,
      esAdmin: input.esAdmin,
      modulosPermitidos: ModuloSistema.desdeClaves(input.modulos ?? []),
      sucursalId,
      otrosLocales,
    });
    await this.usuarios.guardar(usuario);
    await this.publisher.publish(usuario.pullDomainEvents());
    return { id: usuario.id.toString() };
  }

  /**
   * El tope se comprueba acá y no en el dominio porque es política comercial:
   * el dominio de un usuario no sabe nada de planes ni de precios. Mismo
   * criterio que el tope de locales en `AbrirSucursalUseCase`.
   *
   * Cuentan solo los ACTIVOS: desactivar a alguien que dejó de trabajar libera
   * su puesto, que es lo que el dueño espera y lo que dice el mensaje del
   * error.
   */
  private async comprobarTopeDelPlan(): Promise<void> {
    await comprobarTopeDelNegocio(this.plan, this.usuarios);
  }

  private readonly nombreDelLocal = async (id: string): Promise<string | null> =>
    (await this.nombres?.nombresDe([id]))?.get(id) ?? null;
}
