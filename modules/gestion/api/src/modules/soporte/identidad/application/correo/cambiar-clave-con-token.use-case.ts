import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TokenDeCorreo } from '../../domain/entities/token-de-correo.entity';
import { PasswordHash } from '../../domain/value-objects/password-hash.vo';
import { TokenDeCorreoRepository } from '../../domain/repositories/token-de-correo.repository';
import { UsuarioRepository } from '../../domain/repositories/usuario.repository';
import { EnlaceYaNoSirveException } from '../../identidad.exceptions';
import { ContextoDeNegocioPort } from '../ports/contexto-de-negocio.port';
import { ComprobarClaveNuevaUseCase } from '../usuario/comprobar-clave-nueva.use-case';
import { CandadoDeEntrada } from '../auth/candado-de-entrada';

/** Lo mismo que exige el alta: una clave corta acá sería un agujero abierto. */
export const LARGO_MINIMO_DE_CLAVE = 8;

export interface CambiarClaveConTokenInput {
  /** El token tal cual venía en el enlace del correo. */
  token: string;
  password: string;
}

/** Hashea la clave. Lo implementa infraestructura; el dominio no sabe de bcrypt. */
export interface HasheadorDeClaves {
  hashear(plano: string): Promise<string>;
}

/**
 * PONER UNA CLAVE NUEVA con el enlace que llegó al correo.
 *
 * El token se usa UNA VEZ y se marca usado antes de tocar la clave: si dos
 * pedidos llegan juntos, solo uno pasa. Y de paso confirma el correo, porque
 * quien abrió ese enlace probó que la casilla es suya.
 *
 * Esa promesa la cumple `usarSiVigente` — un UPDATE condicional sobre la fila
 * del token — y NO `token.usar()` sobre la copia leída, que era lo que había
 * antes (auditoría 24-08, P5): dos pestañas con el mismo enlace mandando
 * claves distintas leían ambas el token sin usar, lo "marcaban" cada una en su
 * copia y cambiaban la clave las dos; la que quedaba era la del último en
 * escribir, no necesariamente la que el usuario cree haber puesto. Ahora la
 * base decide un solo ganador y el perdedor recibe "el enlace ya se usó".
 *
 * El claim va ANTES del cambio de clave y en su propia transacción: si el
 * proceso muere entre medio, el enlace queda quemado y la clave vieja intacta
 * — falla cerrado, y el usuario pide un enlace nuevo. Lo contrario (clave
 * cambiada con enlace vivo) sería un enlace de un solo uso que sirve dos veces.
 */
export class CambiarClaveConTokenUseCase {
  constructor(
    private readonly usuarios: UsuarioRepository,
    private readonly tokens: TokenDeCorreoRepository,
    private readonly hash: HasheadorDeClaves,
    private readonly contexto: ContextoDeNegocioPort,
    private readonly comprobar: ComprobarClaveNuevaUseCase = new ComprobarClaveNuevaUseCase(),
    /** Opcional para los tests que no lo necesitan: sin él no se libera nada. */
    private readonly candado?: CandadoDeEntrada,
  ) {}

  async execute(input: CambiarClaveConTokenInput, ahora: Date = new Date()): Promise<void> {
    if (input.password.length < LARGO_MINIMO_DE_CLAVE) {
      throw new EnlaceYaNoSirveException(
        `la clave necesita al menos ${LARGO_MINIMO_DE_CLAVE} caracteres`,
      );
    }
    // La búsqueda del token va FUERA del negocio a propósito: quien viene del
    // correo no tiene sesión, así que todavía no se sabe de qué negocio es. El
    // repositorio busca por el hash entre todos y devuelve a cuál pertenece.
    const guardado = await this.tokens.buscarPorHash(TokenDeCorreo.hashear(input.token));
    if (guardado === null || guardado.token.uso !== 'recuperar_clave') {
      throw new EnlaceYaNoSirveException('el enlace no es válido');
    }

    // Y todo el resto va ADENTRO. Sin esto, guardar el token y buscar al
    // usuario corrían contra el negocio de la sesión (que no existe) y el
    // flujo entero moría con un "identificador inválido".
    return this.contexto.enElNegocio(guardado.tenantId, async () => {
      const usuario = await this.usuarios.buscarPorId(
        UniqueEntityId.desde(guardado.token.usuarioId),
      );
      if (usuario === null) {
        throw new EnlaceYaNoSirveException('el enlace no es válido');
      }
      // EL ENLACE ES DEL CORREO DE HOY (29-11-2026, #150). Si a la cuenta le
      // cambiaron el correo después de mandarlo, la casilla vieja ya no abre
      // nada. Los de antes de este cambio (sin correo guardado) siguen
      // sirviendo sus dos horas, pero no confirman ningún correo.
      if (guardado.token.correo !== null && !guardado.token.esParaElCorreo(usuario.email?.valor)) {
        throw new EnlaceYaNoSirveException('el enlace era para otro correo');
      }
      // La clave se comprueba ANTES de gastar el enlace: si es de las que se
      // adivinan, la persona elige otra con el mismo enlace, sin tener que
      // pedir un correo nuevo.
      await this.comprobar.execute({
        clave: input.password,
        username: usuario.username.valor,
        negocioId: guardado.tenantId,
      });

      // El claim atómico: solo la petición que de verdad estampó `usado_el`
      // sigue. La segunda del doble click (o de la segunda pestaña) muere acá,
      // con la clave todavía sin tocar.
      if (!(await this.tokens.usarSiVigente(guardado.token.tokenHash, ahora))) {
        throw new EnlaceYaNoSirveException('el enlace ya se usó o se venció');
      }

      // Y corta las sesiones abiertas con la clave vieja: quien pide una clave
      // nueva por correo muchas veces es porque alguien más estaba usando la suya.
      usuario.cambiarPasswordHash(PasswordHash.crear(await this.hash.hashear(input.password)), ahora);
      // Si pudo abrir el correo, el correo es suyo. No hace falta un paso más.
      // Solo si el enlace sabe a qué correo se mandó y es el de hoy.
      if (guardado.token.esParaElCorreo(usuario.email?.valor)) usuario.confirmarCorreo(ahora);
      await this.usuarios.guardar(usuario);
      // Y LOS OTROS ENLACES VIVOS SE APAGAN: pedir uno nuevo ya no apaga los
      // anteriores, así que se apagan acá, al usar el primero.
      await this.tokens.invalidarLosDe(usuario.id.toString(), 'recuperar_clave');
      // Y libera la cuenta: quien se bloqueó probando claves y pidió el enlace
      // tiene que poder entrar con la nueva al tiro.
      await this.candado?.liberarUsuario({
        negocioId: guardado.tenantId,
        username: usuario.username.valor,
        email: usuario.email?.valor ?? null,
        usuarioId: usuario.id.toString(),
      });
    });
  }
}
