import { CorreoPort } from '@shared/application/correo.port';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TokenDeCorreo } from '../../domain/entities/token-de-correo.entity';
import { TokenDeCorreoRepository } from '../../domain/repositories/token-de-correo.repository';
import { UsuarioRepository } from '../../domain/repositories/usuario.repository';
import {
  CorreoNoConfiguradoException,
  CorreoYaConfirmadoException,
  NegocioDelUsuarioNoEncontradoException,
  UsuarioNoEncontradoException,
  UsuarioSinCorreoException,
} from '../../identidad.exceptions';
import { DirectorioDeNegociosPort } from '../ports/directorio-de-negocios.port';
import { correoDeVerificacion } from './plantillas-de-correo';

export interface ReenviarConfirmacionInput {
  /** El usuario de la sesión: se pide para uno mismo, nunca para otro. */
  usuarioId: string;
  /** Su negocio, para que el enlace vuelva a SU dirección. */
  tenantId: string;
}

/**
 * MANDAR DE NUEVO EL ENLACE PARA CONFIRMAR EL CORREO.
 *
 * El correo de bienvenida se pierde, cae en spam o vence a los dos días, y sin
 * el correo confirmado nadie puede recuperar su clave. Antes de esto, el
 * comentario del alta decía que se podía pedir de nuevo y no había por dónde.
 *
 * Tres reglas:
 *
 * 1. PARA UNO MISMO. El usuario sale de la sesión, no del pedido: nadie manda
 *    enlaces a la casilla de otro.
 * 2. EL ENLACE NUEVO APAGA LOS ANTERIORES. Si quedaran vivos, el más viejo
 *    seguiría confirmando desde una bandeja que quizás ya no es suya.
 * 3. SI EL CORREO NO SALE, SE DICE. Acá la persona está mirando la pantalla
 *    esperando el enlace: responder "listo" cuando no se mandó nada la deja
 *    esperando un correo que no va a llegar. Eso vale para el servicio que
 *    falla y para la instalación que no manda correos (`CORREO_NO_CONFIGURADO`).
 *
 * El tope de pedidos (3 cada 10 minutos por usuario) no vive acá: lo pone el
 * endpoint, que es donde se cuentan los pedidos.
 */
export class ReenviarConfirmacionDeCorreoUseCase {
  constructor(
    private readonly usuarios: UsuarioRepository,
    private readonly tokens: TokenDeCorreoRepository,
    private readonly correo: CorreoPort,
    private readonly negocios: DirectorioDeNegociosPort,
  ) {}

  async execute(input: ReenviarConfirmacionInput, ahora: Date = new Date()): Promise<void> {
    // SIN SERVICIO DE CORREO NO SE FINGE QUE SALIÓ. Se corta antes de tocar los
    // enlaces: apagar el que tenía para "mandar" uno que queda escrito en un log
    // no le sirve a nadie.
    if (!this.correo.estaConfigurado()) {
      throw new CorreoNoConfiguradoException();
    }
    const usuario = await this.usuarios.buscarPorId(UniqueEntityId.desde(input.usuarioId));
    if (usuario === null) {
      throw new UsuarioNoEncontradoException(input.usuarioId);
    }
    if (usuario.email === null) {
      throw new UsuarioSinCorreoException();
    }
    if (usuario.emailVerificadoEl !== null) {
      throw new CorreoYaConfirmadoException();
    }
    const [negocio] = await this.negocios.buscarPorIds([input.tenantId]);
    if (negocio === undefined) {
      throw new NegocioDelUsuarioNoEncontradoException();
    }

    await this.tokens.invalidarLosDe(usuario.id.toString(), 'verificar_correo');
    const { token, enClaro } = TokenDeCorreo.emitir({
      usuarioId: usuario.id.toString(),
      uso: 'verificar_correo',
      ahora,
      correo: usuario.email.valor,
    });
    await this.tokens.guardar(token);

    await this.correo.enviar(
      correoDeVerificacion({
        para: usuario.email.valor,
        nombreNegocio: negocio.nombre,
        usuario: usuario.username.valor,
        enlace: `https://${negocio.subdominio}.higestio.com/verificar-correo?t=${enClaro}`,
      }),
    );
  }
}
