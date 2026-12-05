import { NombreUsuario } from '../../domain/value-objects/nombre-usuario.vo';
import { TokenAcceso } from '../../domain/value-objects/token-acceso.vo';
import { UsuarioRepository } from '../../domain/repositories/usuario.repository';
import { CredencialesInvalidasException } from '../../identidad.exceptions';
import { CandadoDeEntrada, cuentaPorUsuario } from './candado-de-entrada';

export interface IniciarSesionInput {
  username: string;
  password: string;
  /** Desde qué IP, para el tope por cuenta. `null`/ausente fuera de HTTP. */
  ip?: string | null;
  /**
   * De qué negocio es la cuenta (el `X-Tenant` de la petición). Hace falta
   * para el tope: `admin` existe en todos los negocios, y el `admin` de El Sol
   * no es la misma cuenta que el de La Luna.
   */
  negocioId?: string | null;
}
export interface IniciarSesionOutput {
  payload: TokenAcceso;
}

export interface HashService {
  verificar(plaintext: string, hash: string): Promise<boolean>;
}

/**
 * UN HASH DE BCRYPT QUE NO ABRE NINGUNA CUENTA, con el mismo costo que los de
 * verdad (10).
 *
 * Cuando el usuario no existe se compara igual contra este. Sin eso, "no
 * existe" contestaba en un par de milisegundos y "existe pero la clave está
 * mal" tardaba lo que tarda bcrypt (decenas de ms): con un cronómetro se podía
 * averiguar qué usuarios hay en cada negocio sin acertar ninguna clave.
 */
export const HASH_DE_RELLENO = '$2b$10$FCN2czUqwSW8WG9KrRYDZ.Hc.P7U4PnNWNHzkV3ozR6lHWOaHjHgW';

export class IniciarSesionUseCase {
  constructor(
    private readonly usuarios: UsuarioRepository,
    private readonly hashService: HashService,
    /** Opcional para los tests que no prueban el tope: sin él no se cuenta nada. */
    private readonly candado?: CandadoDeEntrada,
  ) {}

  async execute(input: IniciarSesionInput, ahora: Date = new Date()): Promise<IniciarSesionOutput> {
    const username = NombreUsuario.crear(input.username);
    const intento = { cuenta: cuentaPorUsuario(input.negocioId, username.valor), ip: input.ip ?? null };

    const usuario = await this.usuarios.buscarPorUsername(username);
    // Primero el tope: mientras dura el bloqueo ni se mira la clave. El intento
    // queda contado desde ya, y se borra si sale bien. Lo anotado antes del
    // último cambio de clave no cuenta: si el dueño le repuso la clave a la
    // cajera bloqueada (aunque sea con un script de soporte), ella entra.
    await this.candado?.intentar(intento, ahora, usuario?.credencialesCambiadasEl ?? null);

    const hash = usuario !== null && usuario.activo ? usuario.passwordHash.valor : HASH_DE_RELLENO;
    // Siempre UNA comparación, exista o no: el tiempo de respuesta no dice nada.
    const passwordValida = await this.hashService.verificar(input.password, hash);
    if (usuario === null || !usuario.activo || !passwordValida) {
      await this.candado?.fallo(intento, ahora);
      throw new CredencialesInvalidasException();
    }
    await this.candado?.exito(intento);

    const payload = TokenAcceso.crear({
      usuarioId: usuario.id.toString(),
      tenantId: '',
      esAdmin: usuario.esAdmin,
      modulos: usuario.modulosPermitidos.map((m) => m.clave),
      sucursalId: usuario.sucursalId,
      locales: usuario.locales,
    });
    return { payload };
  }
}
