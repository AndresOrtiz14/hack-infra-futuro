import { CorreoPort } from '@shared/application/correo.port';
import { TokenDeCorreo } from '../../domain/entities/token-de-correo.entity';
import { TokenDeCorreoRepository } from '../../domain/repositories/token-de-correo.repository';
import { UsuarioRepository } from '../../domain/repositories/usuario.repository';
import { correoDeRecuperacion } from './plantillas-de-correo';
import { ContextoDeNegocioPort } from '../ports/contexto-de-negocio.port';
import { DirectorioDeNegociosPort } from '../ports/directorio-de-negocios.port';

export interface PedirRecuperacionInput {
  /** El correo que la persona escribió. */
  email: string;
  /**
   * El negocio que la persona eligió (el `X-Tenant` de la petición). Puede
   * faltar: entonces el sistema averigua en qué negocios trabaja ese correo, y
   * le manda un enlace por cada uno.
   *
   * Es el id y NO lo que se escribió en "empresa", a propósito: la dirección
   * del enlace sale de lo guardado para ese negocio, nunca de lo que vino en
   * el pedido. Ver `mandarEnElNegocioActual`.
   */
  negocioId?: string | null;
}

/**
 * "OLVIDÉ MI CONTRASEÑA".
 *
 * Hasta hoy esto no existía. Dentro del negocio, el administrador le reinicia la
 * clave a cualquiera de su equipo, pero al administrador no le queda nadie
 * arriba: si era el dueño solo, el negocio entero quedaba encerrado afuera hasta
 * que alguien de soporte se la cambiara a mano contra la base.
 *
 * DOS DECISIONES QUE PARECEN RARAS Y NO LO SON:
 *
 * 1. SIEMPRE CONTESTA LO MISMO, exista o no ese correo. Si dijera "ese correo no
 *    está registrado", cualquiera podría ir probando direcciones para averiguar
 *    quién es cliente nuestro. Y si dijera "te mandamos el enlace" solo cuando
 *    existe, la diferencia entre las dos respuestas diría exactamente lo mismo.
 * 2. SOLO SI EL CORREO ESTÁ CONFIRMADO. Si no, alguien que se registró
 *    escribiendo mal su correo (o poniendo el de otro) le estaría regalando el
 *    acceso a su cuenta al dueño de esa casilla.
 *
 * Y UNA TERCERA, MÁS NUEVA: NO HACE FALTA ACORDARSE DE LA EMPRESA. Quien
 * olvidó la contraseña muchas veces tampoco se acuerda del nombre corto del
 * negocio; pedírselo era dejarla afuera dos veces. Si no lo escribe, el sistema
 * busca el correo en todos los negocios y le manda un enlace por cada uno donde
 * trabaje (cada correo dice a qué negocio vuelve). Nada se revela por fuera del
 * correo: la respuesta en pantalla es la misma de siempre.
 */
export class PedirRecuperacionDeClaveUseCase {
  constructor(
    private readonly usuarios: UsuarioRepository,
    private readonly tokens: TokenDeCorreoRepository,
    private readonly correo: CorreoPort,
    private readonly contexto?: ContextoDeNegocioPort,
    private readonly negocios?: DirectorioDeNegociosPort,
  ) {}

  async execute(input: PedirRecuperacionInput, ahora: Date = new Date()): Promise<void> {
    const buscado = input.email.trim().toLowerCase();
    if (this.contexto === undefined || this.negocios === undefined) return;
    if (input.negocioId) {
      // Con empresa: solo ese negocio, y con SU dirección guardada. Si el id no
      // es de ningún negocio, no se manda nada (y se contesta lo mismo).
      const [negocio] = await this.negocios.buscarPorIds([input.negocioId]);
      if (negocio === undefined) return;
      await this.contexto.enElNegocio(negocio.tenantId, () =>
        this.mandarEnElNegocioActual(buscado, negocio.subdominio, negocio.nombre, ahora),
      );
      return;
    }
    // Sin empresa: en cada negocio donde ese correo tenga un usuario, con la
    // dirección de ese negocio en el enlace.
    const candidatos = await this.usuarios.buscarActivosPorEmailEnTodosLosNegocios(buscado);
    const tenants = [...new Set(candidatos.map((c) => c.tenantId))];
    if (tenants.length === 0) return;
    const conocidos = await this.negocios.buscarPorIds(tenants);
    for (const negocio of conocidos) {
      await this.contexto.enElNegocio(negocio.tenantId, () =>
        this.mandarEnElNegocioActual(buscado, negocio.subdominio, negocio.nombre, ahora),
      );
    }
  }

  /**
   * `subdominio` y `nombreNegocio` llegan SIEMPRE del directorio de negocios,
   * nunca del pedido. El enlace lleva un token que abre la cuenta: si su
   * dirección la pudiera elegir quien pide el correo, bastaba con pedirlo para
   * otro y poner un sitio propio como "empresa" para recibir el token.
   */
  private async mandarEnElNegocioActual(buscado: string, subdominio: string, nombreNegocio: string, ahora: Date): Promise<void> {
    const usuario = (await this.usuarios.listar()).find(
      (u) => u.email?.valor === buscado && u.activo && u.emailVerificadoEl !== null,
    );
    // Se corta ACÁ, en silencio: quien llama contesta lo mismo igual.
    if (usuario === undefined) {
      return;
    }

    // EL ENLACE ANTERIOR NO SE APAGA (29-11-2026, #150 de la lista). Antes
    // cada pedido apagaba el anterior, y como cualquiera puede pedirlo con solo
    // saber el correo, alguien podía ir anulando los enlaces del dueño antes de
    // que alcanzara a usarlos. Los vivos duran dos horas, van todos a la misma
    // casilla, y al usar uno se apagan los demás (`CambiarClaveConTokenUseCase`).
    const { token, enClaro } = TokenDeCorreo.emitir({
      usuarioId: usuario.id.toString(),
      uso: 'recuperar_clave',
      ahora,
      correo: buscado,
    });
    await this.tokens.guardar(token);

    await this.correo.enviar(
      correoDeRecuperacion({
        para: buscado,
        nombreNegocio,
        usuario: usuario.username.valor,
        // Vuelve a SU dirección, no a la nuestra: es donde entra todos los días.
        enlace: `https://${subdominio}.higestio.com/nueva-clave?t=${enClaro}`,
      }),
    );
  }
}
