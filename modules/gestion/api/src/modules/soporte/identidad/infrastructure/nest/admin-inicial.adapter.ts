import { Injectable, Logger } from '@nestjs/common';
import { CorreoPort } from '@shared/application/correo.port';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { AdminInicial, AdminInicialPort } from '@modules/tenancy/domain/ports/admin-inicial.port';
import { Usuario } from '../../domain/entities/usuario.entity';
import { Email } from '@shared/domain/value-objects/email.vo';
import { NombreUsuario } from '../../domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '../../domain/value-objects/password-hash.vo';
import { UsuarioRepository } from '../../domain/repositories/usuario.repository';
import { TokenDeCorreoRepository } from '../../domain/repositories/token-de-correo.repository';
import { TokenDeCorreo } from '../../domain/entities/token-de-correo.entity';
import { correoDeBienvenida } from '../../application/correo/plantillas-de-correo';
import { BcryptHashService } from './bcrypt-hash.service';
import { IdentidadDeGooglePort } from '../../application/ports/identidad-de-google.port';

/**
 * Crea el primer usuario del negocio con la clave que eligió quien se registra.
 *
 * Corre dentro del scope del tenant recién creado: el alta puede venir de una
 * petición pública, sin tenant activo, así que el contexto se abre acá a mano.
 *
 * Si ya existe un usuario con ese nombre no hace nada. Es lo que hace que
 * convivir con `OnTenantCreadoHandler` sea seguro: los dos caminos pueden
 * dispararse y solo el primero crea.
 */
@Injectable()
export class AdminInicialAdapter extends AdminInicialPort {
  private readonly logger = new Logger(AdminInicialAdapter.name);

  constructor(
    private readonly usuarios: UsuarioRepository,
    private readonly hash: BcryptHashService,
    private readonly tokens: TokenDeCorreoRepository,
    private readonly correo: CorreoPort,
    private readonly google: IdentidadDeGooglePort,
  ) {
    super();
  }

  /**
   * REGISTRARSE CON GOOGLE ES DISTINTO A ENTRAR CON GOOGLE, y por eso acá sí se
   * crea la cuenta.
   *
   * La regla de que "Google no crea usuarios" (RN-20) protege una cosa
   * concreta: que nadie se meta a un negocio AJENO. Acá el negocio no existe
   * todavía y lo está creando quien se registra, así que no hay tercero a quien
   * perjudicar. Lo que sigue prohibido es que Google cree una cuenta DENTRO de
   * una empresa que ya existe.
   *
   * Se exige `email_verified`: una cuenta de Google se puede crear declarando un
   * correo ajeno, y ese correo va a ser justamente la llave para recuperar el
   * acceso del dueño.
   */
  async correoVerificadoDeGoogle(idToken: string): Promise<string | null> {
    const identidad = await this.google.verificar(idToken);
    if (identidad === null || !identidad.emailVerificado) {
      return null;
    }
    return identidad.email.trim().toLowerCase();
  }

  async crear(datos: AdminInicial): Promise<void> {
    await TenantContext.run(datos.tenantId, async () => {
      const username = NombreUsuario.crear(datos.username);
      if (await this.usuarios.buscarPorUsername(username)) {
        return;
      }
      const usuario = Usuario.crear({
        username,
        nombre: `Administrador de ${datos.nombreNegocio}`,
        // Queda en el usuario, no solo en la ficha del negocio: es a la
        // persona a quien hay que escribirle si pierde el acceso. Y es lo que
        // después permite entrar con Google sin escribir la empresa (RN-24).
        email: datos.email ? Email.crear(datos.email) : null,
        passwordHash: PasswordHash.crear(await this.hash.hashear(datos.password)),
        esAdmin: true,
        // Es quien crea el negocio: su clave, su rol y el correo los toca solo él.
        esDueno: true,
      });
      // Ya lo confirmó Google: pedirle que confirme de nuevo sería un trámite
      // inventado, y encima el primero que ve del sistema.
      const conGoogle = datos.emailVerificado === true;
      if (datos.email && conGoogle) {
        usuario.confirmarCorreo(new Date());
      }
      await this.usuarios.guardar(usuario);
      // LA BIENVENIDA SALE DESPUÉS, SIN QUE EL ALTA LA ESPERE (29-11-2026, #149).
      // Antes el registro esperaba a Resend, y si Resend se pegaba la persona
      // se quedaba mirando el botón girando con su negocio ya creado. No lanza
      // nunca: lo que falla queda en el log.
      if (datos.email) {
        void this.darLaBienvenida(usuario.id.toString(), username.valor, datos, conGoogle);
      }
    });
  }

  /**
   * El correo de bienvenida: la dirección, el usuario, que también puede entrar
   * con el correo y, si no vino de Google, el botón para confirmarlo.
   *
   * Sale también al que se registró con Google, sin el botón: la dirección y el
   * usuario los necesita igual, y es el correo que va a buscar el día que no se
   * acuerde de cómo entrar.
   *
   * SI FALLA, NO TUMBA EL ALTA. El negocio ya está creado y la persona está
   * esperando entrar: dejarla afuera porque el servicio de correo tuvo un mal
   * minuto sería cambiar un problema chico por uno grande. Queda en el log con
   * el negocio, y desde adentro puede pedir otro enlace para confirmar el correo
   * (`POST /auth/reenviar-confirmacion`).
   */
  private async darLaBienvenida(
    usuarioId: string,
    username: string,
    datos: AdminInicial,
    conGoogle: boolean,
  ): Promise<void> {
    const direccion = `https://${datos.subdominio}.higestio.com`;
    try {
      let enlaceParaConfirmar: string | null = null;
      if (!conGoogle) {
        const { token, enClaro } = TokenDeCorreo.emitir({
          usuarioId,
          uso: 'verificar_correo',
          ahora: new Date(),
          correo: datos.email,
        });
        await this.tokens.guardar(token);
        enlaceParaConfirmar = `${direccion}/verificar-correo?t=${enClaro}`;
      }
      await this.correo.enviar(
        correoDeBienvenida({
          para: datos.email as string,
          nombreNegocio: datos.nombreNegocio,
          usuario: username,
          direccion,
          enlaceParaConfirmar,
        }),
      );
    } catch (error) {
      this.logger.error(
        `No se pudo mandar el correo de bienvenida del negocio ${datos.nombreNegocio} (${datos.subdominio}): ${
          error instanceof Error ? error.message : 'error desconocido'
        }`,
      );
    }
  }
}
