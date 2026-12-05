import { randomInt } from 'node:crypto';
import { UsuarioRepository } from '../../domain/repositories/usuario.repository';
import { UsuarioNoEncontradoException } from '../../identidad.exceptions';
import { CambiarPasswordUseCase } from './cambiar-password.use-case';

/** Lo que vuelve a la consola: con qué entra el dueño y su clave nueva, que se muestra una vez. */
export interface ClaveRepuesta {
  usuarioId: string;
  usuario: string;
  nombre: string;
  clave: string;
}

/**
 * Sin letras ni números que se confunden al dictarlos (0 y o, 1, l e i): la
 * clave se pasa por teléfono o por WhatsApp.
 */
const LETRAS = 'abcdefghjkmnpqrstuvwxyz23456789';

/** Doce al azar en tres grupos de cuatro: `k7wp-3hxa-9mtd`. Unos 59 bits. */
export function claveAlAzar(): string {
  const grupo = () => Array.from({ length: 4 }, () => LETRAS[randomInt(LETRAS.length)]).join('');
  return `${grupo()}-${grupo()}-${grupo()}`;
}

/**
 * REPONER LA CLAVE DEL DUEÑO DESDE LA CONSOLA DE LA PLATAFORMA (29-11-2026,
 * #147 de la lista).
 *
 * Sin el correo confirmado, "olvidé mi clave" no le llega a nadie, y el caso
 * se resolvía entrando a la base por SSH. Esto le pone al dueño una clave al
 * azar, con el mismo camino que usa el administrador para reponerle la clave a
 * otra persona (`CambiarPasswordUseCase`): se comprueba contra las reglas de
 * siempre, corta sus sesiones abiertas y le libera el tope de intentos.
 *
 * Corre dentro del negocio del dueño: quien lo llama abre ese contexto. No
 * pasa como actor a nadie del negocio, porque quien lo pide es la plataforma y
 * no otra persona del negocio (la protección del dueño es contra esas).
 *
 * TODAVÍA NO OBLIGA A CAMBIARLA AL ENTRAR: el sistema no tiene esa marca. La
 * consola le pide al dueño que la cambie.
 */
export class ReponerClaveDelDuenoUseCase {
  constructor(
    private readonly usuarios: UsuarioRepository,
    private readonly cambiarPassword: CambiarPasswordUseCase,
    private readonly generar: () => string = claveAlAzar,
  ) {}

  async execute(input: { negocioId: string }, ahora: Date = new Date()): Promise<ClaveRepuesta> {
    const dueno = (await this.usuarios.listar()).find((u) => u.esDueno);
    if (dueno === undefined) {
      throw new UsuarioNoEncontradoException(`el dueño del negocio ${input.negocioId}`);
    }
    const clave = this.generar();
    await this.cambiarPassword.execute(
      { id: dueno.id.toString(), password: clave, negocioId: input.negocioId, actorId: null },
      ahora,
    );
    return { usuarioId: dueno.id.toString(), usuario: dueno.username.valor, nombre: dueno.nombre, clave };
  }
}
