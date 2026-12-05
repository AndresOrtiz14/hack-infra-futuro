import { uuidCanonico } from '@shared/domain/uuid-canonico';
import { UsuarioRepository } from '../../domain/repositories/usuario.repository';
import { DemasiadosIntentosConLaClaveException } from '../../identidad.exceptions';
import { ReglaDeIntentos, RegistroDeIntentosPort } from '../ports/registro-de-intentos.port';

/** Lo único que se necesita del hasheo acá: comparar. */
export interface VerificadorDeClave {
  verificar(plaintext: string, hash: string): Promise<boolean>;
}

const QUINCE_MINUTOS = 15 * 60_000;

/**
 * Cinco claves malas en quince minutos, y ese usuario espera quince minutos.
 *
 * Cinco y no menos: el jefe que tipea apurado sobre la pantalla del cajero se
 * equivoca una o dos veces. Y es por usuario de la sesión, no por negocio: si
 * un cajero se pone a probar, el que queda frenado es él, no el dueño ni los
 * otros cajeros.
 */
export const REGLA_CLAVE_DE_ADMIN: ReglaDeIntentos = { maximo: 5, ventanaMs: QUINCE_MINUTOS, bloqueosMs: [QUINCE_MINUTOS] };

export interface VerificarClaveDeAdminInput {
  clave: string;
  /**
   * Quién la está tipeando: el negocio y el usuario de la sesión. Lo pasa la
   * infraestructura (sale del token). Sin ellos no hay a quién anotarle el
   * fallo y no se cuenta: solo pasa en tests y scripts.
   */
  negocioId?: string | null;
  usuarioId?: string | null;
}

/**
 * ¿Esta clave es la de ALGÚN administrador activo del negocio?
 *
 * Es la autorización de supervisor del mostrador: para una acción delicada
 * (eliminar una caja, cambiar la principal) no importa QUIÉN esté logueado,
 * importa que un dueño la apruebe. El admin en su propia sesión tipea su
 * clave; el cajero llama al jefe y el jefe la tipea sobre la sesión del
 * cajero, sin cerrar nada ni cambiar de usuario.
 *
 * Se prueba contra TODOS los admins activos y no contra uno elegido: el
 * negocio con dos dueños funciona con la clave de cualquiera de los dos. Un
 * admin desactivado no autoriza nada — desactivarlo le corta también esto.
 *
 * CON TOPE DE INTENTOS. La clave de un admin es la misma con la que entra, así
 * que sin tope esto era una forma de probar claves de a miles desde la sesión
 * de un cajero, sin pasar por el tope del login. Ver `REGLA_CLAVE_DE_ADMIN`.
 *
 * Devuelve un booleano y no lanza por la clave mala: el que llama decide qué
 * significa un "no". Lo único que lanza es el bloqueo (429).
 */
export class VerificarClaveDeAdminUseCase {
  constructor(
    private readonly usuarios: UsuarioRepository,
    private readonly hash: VerificadorDeClave,
    /** Opcional para los tests que no prueban el tope: sin él no se cuenta nada. */
    private readonly intentos?: RegistroDeIntentosPort,
  ) {}

  async execute(input: VerificarClaveDeAdminInput, ahora: Date = new Date()): Promise<boolean> {
    return (await this.adminDeLaClave(input, ahora)) !== null;
  }

  /**
   * Lo mismo que `execute`, pero dice DE QUIÉN es la clave: el id del
   * administrador que la escribió, o `null` si no es de ninguno. Lo que se
   * autoriza con la clave se anota a nombre de ese administrador, no del
   * cajero de la sesión (hallazgo H10 del 03-12-2026).
   */
  async adminDeLaClave(input: VerificarClaveDeAdminInput, ahora: Date = new Date()): Promise<string | null> {
    // Los dos ids canónicos: el mismo uuid escrito de otra forma no puede ser un
    // contador nuevo.
    const negocio = uuidCanonico(input.negocioId);
    const usuario = uuidCanonico(input.usuarioId);
    const llave = negocio !== null && usuario !== null ? `clave-admin:${negocio}|${usuario}` : null;
    // Se cuenta ANTES de comparar (y se borra si sale bien): una ráfaga de
    // pedidos en paralelo no puede pasar entera mientras el primero compara.
    if (llave !== null && this.intentos !== undefined) {
      const hasta = await this.intentos.anotarIntento([{ llave, regla: REGLA_CLAVE_DE_ADMIN }], ahora);
      if (hasta !== null) {
        throw new DemasiadosIntentosConLaClaveException((hasta.getTime() - ahora.getTime()) / 1000);
      }
    }

    const admins = (await this.usuarios.listar()).filter((u) => u.esAdmin && u.activo);
    for (const admin of admins) {
      if (await this.hash.verificar(input.clave, admin.passwordHash.valor)) {
        if (llave !== null) await this.intentos?.olvidar(llave);
        return admin.id.toString();
      }
    }
    return null;
  }
}
