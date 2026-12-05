import { Body, Controller, Post, Get, HttpCode, UnauthorizedException, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { Request } from 'express';
import { SIN_TENANT, TenantContext } from '@shared/infrastructure/tenant-context';
import { uuidCanonico } from '@shared/domain/uuid-canonico';
import { Public } from '@shared/infrastructure/nest/public.decorator';
import { PermitidoSinPlan } from '@shared/infrastructure/nest/permitido-sin-plan.decorator';
import { ModuloLibre } from '../nest/guards/requiere-modulo.decorator';
import { tope } from '@shared/infrastructure/nest/topes-de-intentos';
import { EmisorDeSesiones } from '../nest/emisor-de-sesiones';
import { IniciarSesionUseCase } from '../../application/auth/iniciar-sesion.use-case';
import { IniciarSesionPorCorreoUseCase } from '../../application/auth/iniciar-sesion-por-correo.use-case';
import { IniciarSesionPorCorreoDto } from './dto/iniciar-sesion-por-correo.dto';
import { IniciarSesionConGoogleUseCase } from '../../application/auth/iniciar-sesion-con-google.use-case';
import { IdentidadDeGooglePort } from '../../application/ports/identidad-de-google.port';
import { IniciarSesionDto } from './dto/iniciar-sesion.dto';
import { LoginConGoogleDto, NuevaClaveDto, OlvideMiClaveDto, VerificarCorreoDto } from './dto/correo.dto';
import { PedirRecuperacionDeClaveUseCase } from '../../application/correo/pedir-recuperacion-de-clave.use-case';
import { CambiarClaveConTokenUseCase } from '../../application/correo/cambiar-clave-con-token.use-case';
import { VerificarCorreoUseCase } from '../../application/correo/verificar-correo.use-case';
import { ReenviarConfirmacionDeCorreoUseCase } from '../../application/correo/reenviar-confirmacion-de-correo.use-case';
import { RenovarTokenDto } from './dto/renovar-token.dto';
import { TokenAcceso } from '../../domain/value-objects/token-acceso.vo';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { UsuarioRepository } from '../../domain/repositories/usuario.repository';
import { CorreoPort } from '@shared/application/correo.port';
import { SesionesCerradasPort } from '../../application/ports/sesiones-cerradas.port';

/**
 * QUÉ NEGOCIO TRAE LA PETICIÓN, O `null` SI NO TRAE NINGUNO.
 *
 * El centinela significa que nadie dijo a qué empresa. El contexto lo deja
 * cuando la petición no trae `X-Tenant` ni subdominio, y también cuando no hay
 * ningún scope abierto. No es un negocio:
 * la columna `tenant_id` es un uuid, así que pasarlo como si lo fuera no da
 * "no encontrado" sino un error de formato.
 */
function negocioDeLaPeticion(): string | null {
  // Canónico, y `null` si no es un uuid: sin `X-Tenant`, el contexto podía
  // traer lo que dijera el Host (`api` de api.higestio.com), y eso reventaba
  // más abajo en vez de dar la respuesta de siempre.
  const actual = uuidCanonico(TenantContext.currentTenantId());
  return actual === SIN_TENANT ? null : actual;
}

/**
 * Diez por minuto y por IP. `tope()` lo apaga en la suite e2e con
 * `THROTTLE_OFF`, y en producción ignora esa variable (ver `topes-de-intentos.ts`).
 */
const LIMITE_LOGIN = tope(10);

/** Cuántas veces se puede pedir el enlace para confirmar el correo, y en cuánto tiempo. */
export const REENVIOS_POR_USUARIO = 3;
const DIEZ_MINUTOS = 10 * 60_000;

/**
 * Cuenta los pedidos por usuario y no por IP. En un local todos salen por la
 * misma IP, y el que abusa del botón no es la IP: es la cuenta.
 */
function porUsuarioDeLaSesion(req: Record<string, unknown>): string {
  const usuario = req.user as TokenAcceso | undefined;
  return usuario?.usuarioId ?? String(req.ip);
}

@ApiTags('auth')
// Entrar, renovar la sesión, recuperar la clave y confirmar el correo se puede
// siempre, también con el plan vencido: sin eso el dueño no podría ni entrar a
// pagar (O2-RF4). Va en la clase para que lo que se agregue acá lo herede.
@PermitidoSinPlan()
@Controller('auth')
export class AuthController {
  constructor(
    private readonly iniciarSesion: IniciarSesionUseCase,
    private readonly iniciarPorCorreo: IniciarSesionPorCorreoUseCase,
    private readonly usuarios: UsuarioRepository,
    private readonly pedirRecuperacion: PedirRecuperacionDeClaveUseCase,
    private readonly cambiarClave: CambiarClaveConTokenUseCase,
    private readonly verificar: VerificarCorreoUseCase,
    private readonly iniciarConGoogle: IniciarSesionConGoogleUseCase,
    private readonly google: IdentidadDeGooglePort,
    private readonly correo: CorreoPort,
    private readonly reenviar: ReenviarConfirmacionDeCorreoUseCase,
    private readonly sesiones: EmisorDeSesiones,
    /** "Salir" cierra la sesión en el servidor (19-10-2026). Opcional para las pruebas de antes. */
    private readonly sesionesCerradas?: SesionesCerradasPort,
  ) {}

  /**
   * ¿QUÉ PUEDE OFRECER DE VERDAD ESTA INSTALACIÓN?
   *
   * `google` dice si se muestra el botón de entrar con Google. `correo` dice si
   * hay servicio de correo andando, y con eso el login esconde "olvidé mi
   * clave" en vez de prometer un mensaje que se queda escrito en un log
   * del servidor. Quien no puede leer ese log es justamente la persona que está
   * esperando el correo.
   *
   * Se le pregunta al puerto de correo y no a la variable de entorno: quién
   * manda los correos lo decide el módulo, y el controller no tiene por qué
   * saber cómo se llama la credencial.
   *
   * Sigue siendo público y sigue sin revelar nada: son dos sí o no de la
   * instalación, no dicen nada de ningún negocio ni de ninguna persona.
   */
  @Get('metodos')
  @Public()
  @ApiOperation({ summary: 'Qué formas de entrar ofrece esta instalación' })
  metodosDeEntrada() {
    return { google: this.google.estaConfigurado(), correo: this.correo.estaConfigurado() };
  }

  /**
   * ENTRAR CON GOOGLE, con o sin decir a qué negocio.
   *
   * Si viene `X-Tenant`, se entra ahí. Si no, el caso de uso averigua en qué
   * negocios trabaja ese correo; cuando hay más de uno responde la lista en vez
   * de una sesión, y el navegador vuelve a llamar con el elegido.
   *
   * Con el mismo tope de intentos que el login: es otra puerta a la misma casa
   * y no tiene sentido blindar una y dejar la otra abierta.
   */
  @Post('google')
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: LIMITE_LOGIN, ttl: 60_000 } })
  @HttpCode(200)
  @ApiOperation({ summary: 'Inicia sesión con la cuenta de Google de alguien que ya es usuario' })
  async loginConGoogle(@Body() dto: LoginConGoogleDto) {
    const resultado = await this.iniciarConGoogle.execute({
      idToken: dto.idToken,
      tenantId: negocioDeLaPeticion(),
    });
    if (resultado.tipo === 'elegir-negocio') {
      return { negocios: resultado.negocios.map((n) => ({ subdominio: n.subdominio, nombre: n.nombre })) };
    }
    const sesion = this.emitirSesion(resultado.payload, resultado.tenantId);
    // El nombre solo viaja cuando el negocio lo eligió el servidor: es lo que el
    // navegador pone en la barra lateral y en el ticket de caja, y si no se lo
    // damos muestra "Gestio" a alguien que trabaja en El Sol.
    return resultado.negocio === null
      ? sesion
      : {
          ...sesion,
          negocio: { subdominio: resultado.negocio.subdominio, nombre: resultado.negocio.nombre },
        };
  }

  /**
   * "OLVIDÉ MI CLAVE".
   *
   * CONTESTA LO MISMO EXISTA O NO ESE CORREO, y eso es deliberado: si dijera
   * "ese correo no está registrado", cualquiera podría ir probando direcciones
   * para averiguar quién es cliente nuestro.
   *
   * Con tope de intentos, como el login: es la otra puerta por donde se puede
   * molestar a alguien en serie, llenándole la bandeja de correos que no pidió.
   */
  @Post('olvide-mi-clave')
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: LIMITE_LOGIN, ttl: 60_000 } })
  @HttpCode(200)
  @ApiOperation({ summary: 'Manda el enlace para poner una clave nueva' })
  async olvideMiClave(@Body() dto: OlvideMiClaveDto) {
    // Con empresa se busca en ese negocio (viene resuelto en X-Tenant); sin
    // empresa, el caso de uso la averigua por el correo.
    //
    // LO QUE SE ESCRIBIÓ EN `empresa` YA NO VA AL ENLACE. Antes era el host del
    // enlace tal cual: con `empresa: "sitio-ajeno.com/?"` el correo de verdad,
    // con un token de verdad, mandaba a la persona a otro sitio, y quien lo
    // armó se quedaba con la cuenta. Ahora el caso de uso arma el enlace con la
    // dirección GUARDADA del negocio.
    await this.pedirRecuperacion.execute({
      email: dto.email,
      negocioId: dto.empresa ? negocioDeLaPeticion() : null,
    });
    return {
      mensaje: 'Si ese correo está registrado y confirmado, te llega un enlace en unos minutos.',
    };
  }

  @Post('nueva-clave')
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: LIMITE_LOGIN, ttl: 60_000 } })
  @HttpCode(200)
  @ApiOperation({ summary: 'Pone la clave nueva usando el token del correo' })
  async nuevaClave(@Body() dto: NuevaClaveDto) {
    await this.cambiarClave.execute({ token: dto.token, password: dto.password });
    return { mensaje: 'Listo. Ya puedes entrar con tu clave nueva.' };
  }

  @Post('verificar-correo')
  @Public()
  @UseGuards(ThrottlerGuard)
  // El mismo tope que el resto de las puertas sin sesión, y con el mismo
  // interruptor de la suite (que en producción no apaga nada).
  @Throttle({ default: { limit: LIMITE_LOGIN, ttl: 60_000 } })
  @HttpCode(200)
  @ApiOperation({ summary: 'Confirma que el correo es del dueño, con el token del enlace' })
  async verificarCorreo(@Body() dto: VerificarCorreoDto) {
    return this.verificar.execute(dto.token);
  }

  /**
   * Diez intentos por minuto y por IP.
   *
   * Es lo que separa "me equivoqué de clave" de "alguien está probando claves
   * de a miles". El tope es generoso a propósito: un cajero que tipea mal la
   * clave tres veces seguidas no puede quedar afuera del turno.
   *
   * En los TESTS se desactiva (`THROTTLE_OFF`): la suite hace decenas de logins
   * seguidos desde la misma IP y se cortaría sola. En producción no se apaga.
   *
   * Y ADEMÁS UN TOPE POR CUENTA (`CandadoDeEntrada`, en el caso de uso): cinco
   * fallos de la misma cuenta desde la misma IP y esa pareja espera, o treinta
   * desde la misma IP contra cualquier cuenta y esa IP espera (429
   * `DEMASIADOS_INTENTOS`). Ese no se apaga nunca: es el que frena a quien
   * prueba despacio. La cuenta entera no se bloquea: así un extraño no deja
   * afuera al dueño.
   */
  @Post('login')
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: LIMITE_LOGIN, ttl: 60_000 } })
  @HttpCode(200)
  @ApiOperation({ summary: 'Inicia sesión y retorna access token + refresh token' })
  async login(@Body() dto: IniciarSesionDto, @Req() req: { ip?: string }) {
    // La IP y el negocio son para el tope por cuenta (`CandadoDeEntrada`): el
    // de arriba cuenta por IP, este por cuenta, y hacen falta los dos.
    const { payload } = await this.iniciarSesion.execute({
      username: dto.username,
      password: dto.password,
      ip: req.ip ?? null,
      negocioId: negocioDeLaPeticion(),
    });
    return this.emitirSesion(payload);
  }

  /**
   * ENTRAR CON EL CORREO, sin escribir la empresa. El sistema averigua el
   * negocio; la clave es lo único que abre y lo único que revela (ver el
   * caso de uso). Misma sesión que las otras dos puertas.
   */
  @Post('login-correo')
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: LIMITE_LOGIN, ttl: 60_000 } })
  @HttpCode(200)
  @ApiOperation({ summary: 'Inicia sesión con correo y clave; el negocio lo averigua el sistema' })
  async loginPorCorreo(@Body() dto: IniciarSesionPorCorreoDto, @Req() req: { ip?: string }) {
    const resultado = await this.iniciarPorCorreo.execute({
      email: dto.email,
      password: dto.password,
      subdominio: dto.subdominio ?? null,
      ip: req.ip ?? null,
    });
    if (resultado.tipo === 'elegir-negocio') {
      return { negocios: resultado.negocios.map((n) => ({ subdominio: n.subdominio, nombre: n.nombre })) };
    }
    return {
      ...this.emitirSesion(resultado.payload, resultado.tenantId),
      negocio: { subdominio: resultado.negocio.subdominio, nombre: resultado.negocio.nombre },
    };
  }

  /**
   * La sesión que se entrega, venga de la clave o de Google.
   *
   * Es EL MISMO token en los dos casos a propósito: cómo entró alguien no
   * cambia lo que puede hacer adentro, y tener dos formas de armar la sesión
   * es la manera segura de que un día una quede sin un permiso que la otra sí
   * revisa.
   *
   * `tenantId` se pasa explícito cuando el negocio no salió de la petición sino
   * que lo averiguó el sistema (entrar con Google sin escribir la empresa). Ahí
   * el contexto ya se cerró y preguntarle al `TenantContext` daría el tenant por
   * defecto: una sesión firmada para el negocio equivocado.
   */
  private emitirSesion(payload: TokenAcceso, tenantId?: string) {
    return this.sesiones.emitir({
      usuarioId: payload.usuarioId,
      tenantId: tenantId ?? TenantContext.currentTenantId(),
      esAdmin: payload.esAdmin,
      modulos: payload.modulos,
      sucursalId: payload.sucursalId ?? null,
      locales: payload.locales,
    });
  }

  /**
   * "SALIR" DE VERDAD (19-10-2026): anota la sesión como cerrada y su
   * renovación deja de servir, aunque alguien la haya copiado. El token de
   * acceso que ya está en la mano dura sus minutos y no se renueva.
   *
   * Público y con la renovación en el cuerpo, como `refresh`: se tiene que
   * poder salir aunque el acceso ya haya vencido. Contesta 204 siempre, también
   * con una renovación que no vale: no hay nada que decirle a quien sale.
   */
  @Post('salir')
  @Public()
  @HttpCode(204)
  @ApiOperation({ summary: 'Cierra la sesión en el servidor: su renovación deja de servir' })
  async salir(@Body() dto: RenovarTokenDto): Promise<void> {
    let sesion: { usuarioId: string; inicio: number };
    try {
      sesion = this.sesiones.leerRenovacion(dto.refreshToken);
    } catch {
      return;
    }
    await this.sesionesCerradas?.cerrar(sesion.usuarioId, sesion.inicio);
  }

  @Post('refresh')
  @Public()
  @HttpCode(200)
  @ApiOperation({ summary: 'Renueva el access token usando el refresh token' })
  async refresh(@Body() dto: RenovarTokenDto) {
    // Firma, vencimiento, que sea de renovación y que la sesión no pase de los
    // noventa días desde que se escribió la clave (`EmisorDeSesiones`).
    const payload = this.sesiones.leerRenovacion(dto.refreshToken);
    // La sesión que se cerró con "Salir" no se renueva más (19-10-2026).
    if (await this.sesionesCerradas?.estaCerrada(payload.usuarioId, payload.inicio)) {
      throw new UnauthorizedException('Esta sesión se cerró. Vuelve a entrar con tu clave.');
    }

    // El token nuevo NO copia `esAdmin` ni `modulos` del viejo: los relee de la
    // base. Copiarlos hacía que renovar la sesión reimprimiera permisos que el
    // admin ya había sacado, y que un usuario desactivado siguiera renovando.
    const usuario = await TenantContext.run(payload.tenantId, () =>
      this.usuarios.buscarPorId(UniqueEntityId.desde(payload.usuarioId)),
    );
    if (usuario == null || !usuario.activo) {
      throw new UnauthorizedException('La sesión ya no es válida');
    }
    // Si la clave cambió después de firmar esta renovación, esta sesión es de
    // la clave vieja y no se estira más: es justamente la que hay que cortar.
    if (!usuario.aceptaSesionFirmadaEl(payload.iat)) {
      throw new UnauthorizedException('Tu sesión se cerró porque cambiaron tu clave o tu local. Vuelve a entrar.');
    }

    // Y EL LOCAL TAMBIÉN SE RELEE, que es lo que faltaba.
    //
    // Este token se armaba a mano y se olvidaba de `sucursalId`. El middleware
    // ata la request al local del usuario mirando ese dato, y sin él lo deja
    // trabajar en modo consolidado: el vendedor de un local pasaba a ver el
    // stock, la caja y las ventas de TODOS, y le aparecía el selector de local.
    //
    // Lo peor era que no hacía falta hacer nada raro para que pasara. El front
    // renueva solo y en silencio ante cualquier 401, así que el vendedor se
    // encontraba con eso sin haber tocado nada, y sin enterarse de que su sesión
    // había cambiado de alcance.
    //
    // Se relee de la base por lo mismo que `esAdmin`: si el admin lo cambió de
    // local, la renovación tiene que respetar el cambio y no el token viejo.
    //
    // LA RENOVACIÓN TAMBIÉN SE RENUEVA. Antes se devolvía solo el access, y la
    // renovación vencía a los 7 días de haber entrado aunque se usara todo el
    // día: al séptimo, el cajero tocaba Cobrar y caía en la pantalla de entrar
    // con el cliente esperando. Ahora los 7 días se cuentan desde el último
    // uso, con un techo de noventa desde que entró (`inicio`, que se arrastra
    // de renovación en renovación). Un usuario desactivado igual se corta
    // arriba, en la relectura.
    return this.sesiones.emitir(
      {
        usuarioId: payload.usuarioId,
        tenantId: payload.tenantId,
        esAdmin: usuario.esAdmin,
        modulos: usuario.modulosPermitidos.map((m) => m.clave),
        sucursalId: usuario.sucursalId ?? null,
        locales: usuario.locales,
      },
      new Date(),
      payload.inicio,
    );
  }

  /**
   * El usuario de la sesión, su nombre y si su correo está confirmado.
   *
   * `correo` y `correoConfirmado` se leen de la base y no del token: el token
   * dura días, y el aviso de "confirma tu correo" tiene que desaparecer apenas
   * lo confirma, no cuando la sesión venza.
   *
   * `nombre` es para saludar a la persona en el Resumen (04-11-2026): `null` si
   * no tiene uno cargado, y el front saluda sin nombre.
   */
  @Get('me')
  // Devuelve los datos del PROPIO usuario del token: no hay módulo que gatear.
  @ModuloLibre()
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Retorna los datos del usuario autenticado' })
  async me(@Req() req: Request & { user: TokenAcceso }) {
    const sesion = req.user;
    const usuario = await TenantContext.run(sesion.tenantId, () =>
      this.usuarios.buscarPorId(UniqueEntityId.desde(sesion.usuarioId)),
    );
    const correo = usuario?.email?.valor ?? null;
    return {
      usuarioId: sesion.usuarioId,
      tenantId: sesion.tenantId,
      esAdmin: sesion.esAdmin,
      modulos: sesion.modulos,
      nombre: usuario?.nombre.trim() || null,
      correo,
      correoConfirmado: correo !== null && usuario?.emailVerificadoEl != null,
    };
  }

  /**
   * "MANDAR DE NUEVO" EL ENLACE PARA CONFIRMAR EL CORREO, para uno mismo.
   *
   * El usuario sale de la sesión: no hay forma de pedirlo para otro. Responde
   * 204; `CORREO_YA_CONFIRMADO` (409), `USUARIO_SIN_CORREO` (422) y
   * `CORREO_NO_CONFIGURADO` (409, la instalación no manda correos) le dicen al
   * front que deje de ofrecer el botón.
   *
   * `@ModuloLibre()` a propósito: es la cuenta de la propia persona, no una
   * pantalla, y cualquier usuario con correo la puede necesitar.
   *
   * Tres pedidos cada diez minutos POR USUARIO, no por IP: cada pedido es un
   * correo a una casilla, y sin tope el botón sirve para llenarle la bandeja a
   * alguien. No se apaga con `THROTTLE_OFF` a propósito: ese interruptor existe
   * porque la suite hace decenas de logins desde la misma IP, y este tope cuenta
   * por usuario, así que ninguna suite lo toca sin querer.
   */
  @Post('reenviar-confirmacion')
  @ModuloLibre()
  @ApiBearerAuth()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: REENVIOS_POR_USUARIO, ttl: DIEZ_MINUTOS, getTracker: porUsuarioDeLaSesion } })
  @HttpCode(204)
  @ApiOperation({ summary: 'Manda de nuevo el enlace para confirmar el correo del usuario de la sesión' })
  async reenviarConfirmacion(@Req() req: Request & { user: TokenAcceso }): Promise<void> {
    await this.reenviar.execute({ usuarioId: req.user.usuarioId, tenantId: req.user.tenantId });
  }
}
