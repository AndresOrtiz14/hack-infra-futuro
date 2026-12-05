import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { JwtGuard } from '../nest/guards/jwt.guard';
import { AdminGuard } from '../nest/guards/admin.guard';
import { ModuloLibre } from '../nest/guards/requiere-modulo.decorator';
import { PropioUsuario } from '../nest/guards/propio-usuario.decorator';
import { PermitidoSinPlan } from '@shared/infrastructure/nest/permitido-sin-plan.decorator';
import { BcryptHashService } from '../nest/bcrypt-hash.service';
import { RegistrarUsuarioUseCase } from '../../application/usuario/registrar-usuario.use-case';
import { ListarUsuariosUseCase } from '../../application/usuario/listar-usuarios.use-case';
import { ActivarUsuarioUseCase } from '../../application/usuario/activar-usuario.use-case';
import { DesactivarUsuarioUseCase } from '../../application/usuario/desactivar-usuario.use-case';
import { PromoverAdminUseCase } from '../../application/usuario/promover-admin.use-case';
import { DegradarAdminUseCase } from '../../application/usuario/degradar-admin.use-case';
import { OtorgarModulosUseCase } from '../../application/usuario/otorgar-modulos.use-case';
import { RevocarModulosUseCase } from '../../application/usuario/revocar-modulos.use-case';
import { CambiarPasswordUseCase } from '../../application/usuario/cambiar-password.use-case';
import { CambiarPasswordPropiaUseCase } from '../../application/usuario/cambiar-password-propia.use-case';
import { CorregirUsuarioUseCase } from '../../application/usuario/corregir-usuario.use-case';
import { VerificarAccesoUseCase } from '../../application/usuario/verificar-acceso.use-case';
import { RegistrarUsuarioDto } from './dto/registrar-usuario.dto';
import { ModulosUsuarioDto } from './dto/modulos-usuario.dto';
import { CambiarPasswordDto } from './dto/cambiar-password.dto';
import { CambiarPasswordPropiaDto } from './dto/cambiar-password-propia.dto';
import { CorregirUsuarioDto } from './dto/corregir-usuario.dto';
import { FiadoPorCostumbreQuery } from '../persistence/typeorm/fiado-por-costumbre.query';
import { ComprobarClaveNuevaUseCase } from '../../application/usuario/comprobar-clave-nueva.use-case';
import { EmisorDeSesiones } from '../nest/emisor-de-sesiones';
import { SIN_TENANT, TenantContext } from '@shared/infrastructure/tenant-context';
import { uuidCanonico } from '@shared/domain/uuid-canonico';
import { moduloDelCatalogo } from '@shared/domain/catalogo-modulos';
import { Auditar, ContextoDeAuditoria } from '../nest/auditoria/auditar.decorator';
import { LeccionesVistasPort } from '../../application/ports/lecciones-vistas.port';
import { LeccionVistaDto } from './dto/leccion-vista.dto';

/** Los módulos del cuerpo, como los nombra la pantalla de Usuarios ("Caja", no "caja"). */
function modulosEnPalabras({ body }: ContextoDeAuditoria): string {
  const modulos = Array.isArray(body.modulos) ? (body.modulos as unknown[]) : [];
  return modulos
    .map((m) => (typeof m === 'string' ? (moduloDelCatalogo(m)?.nombre ?? m) : ''))
    .filter((m) => m !== '')
    .join(', ');
}

/** Qué datos de la persona se cambiaron, en palabras. Nunca los valores: el correo es de ella. */
const CAMPOS_DE_LA_PERSONA: Record<string, string> = {
  nombre: 'nombre',
  username: 'usuario de entrada',
  email: 'correo',
  sucursalId: 'local',
  otrosLocales: 'otros locales',
  comisionPorcentaje: 'comisión',
};
function camposCambiados({ body }: ContextoDeAuditoria): string[] {
  return Object.keys(body)
    .filter((k) => k in CAMPOS_DE_LA_PERSONA)
    .map((k) => CAMPOS_DE_LA_PERSONA[k]);
}

/** El negocio de la sesión, o `null` si no hay ninguno abierto. */
function negocioDeLaSesion(): string | null {
  const actual = uuidCanonico(TenantContext.currentTenantId());
  return actual === SIN_TENANT ? null : actual;
}

/**
 * Endpoints de los usuarios del tenant activo (lo resuelve el AuthContextMiddleware).
 * El controller solo traduce HTTP ↔ caso de uso; las reglas viven en el dominio.
 * Nunca se expone el passwordHash en las respuestas: los casos de uso devuelven
 * solo el id (al registrar) o un booleano (al verificar acceso).
 */
@ApiTags('identidad')
@ApiBearerAuth()
// Lo gatea el AdminGuard de la línea de abajo, no un módulo: administrar
// usuarios es del dueño, no de una pantalla que se contrate aparte.
@ModuloLibre()
@UseGuards(JwtGuard, AdminGuard)
@Controller('usuarios')
export class UsuarioController {
  constructor(
    private readonly registrar: RegistrarUsuarioUseCase,
    private readonly listar: ListarUsuariosUseCase,
    private readonly activar: ActivarUsuarioUseCase,
    private readonly desactivar: DesactivarUsuarioUseCase,
    private readonly promover: PromoverAdminUseCase,
    private readonly degradar: DegradarAdminUseCase,
    private readonly otorgarModulos: OtorgarModulosUseCase,
    private readonly revocarModulos: RevocarModulosUseCase,
    private readonly cambiarPassword: CambiarPasswordUseCase,
    private readonly verificarAcceso: VerificarAccesoUseCase,
    private readonly cambiarPasswordPropia: CambiarPasswordPropiaUseCase,
    private readonly corregir: CorregirUsuarioUseCase,
    private readonly hash: BcryptHashService,
    private readonly fiadoPorCostumbre: FiadoPorCostumbreQuery,
    private readonly comprobarClave: ComprobarClaveNuevaUseCase,
    private readonly sesiones: EmisorDeSesiones,
    /** Las lecciones que cada persona ya vio (19-10-2026). Opcional para las pruebas de antes. */
    private readonly lecciones?: LeccionesVistasPort,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Lista los usuarios del tenant (nunca expone el passwordHash)' })
  listarUsuarios() {
    return this.listar.execute();
  }

  /**
   * A QUIÉN SE LE DIO FIADO SIN QUE EL DUEÑO LO MARCARA, porque ya fiaba desde
   * el mostrador (migración `ElQueYaFiabaSigueFiando`). La pantalla de Usuarios
   * se lo cuenta al dueño para que decida si se lo deja. Como todo este
   * controller, solo para administradores.
   */
  @Get('fiado-por-costumbre')
  @ApiOperation({ summary: 'Usuarios a los que se les dio Fiado al desplegar porque ya fiaban desde el mostrador' })
  listarFiadoPorCostumbre() {
    return this.fiadoPorCostumbre.recientes();
  }

  /**
   * El usuario se cambia SU contraseña, sin depender del dueño.
   *
   * Va ANTES de las rutas con `:id` a propósito: Nest resuelve por orden y
   * `/usuarios/mi-password` entraría por `@Patch(':id/...')` si estuviera abajo.
   * El id sale del token, nunca de la URL.
   */
  @Patch('mi-password')
  @PropioUsuario()
  // Cambiar la clave propia no espera a que el plan esté al día (O2-RF4).
  @PermitidoSinPlan()
  @ApiOperation({ summary: 'Cambia la contraseña propia (exige la actual)' })
  async cambiarMiPassword(
    @Req() req: { user?: { usuarioId: string; tenantId: string } },
    @Body() dto: CambiarPasswordPropiaDto,
  ) {
    const { payload } = await this.cambiarPasswordPropia.execute({
      usuarioId: req.user!.usuarioId,
      passwordActual: dto.passwordActual,
      passwordNueva: dto.passwordNueva,
      negocioId: req.user!.tenantId,
    });
    // CAMBIAR LA CLAVE CORTA TODAS LAS SESIONES, también la de este
    // dispositivo. Para no sacar a quien la acaba de cambiar, se le entrega una
    // sesión nueva, la misma que entrega el login. Antes la respuesta venía
    // vacía; quien todavía no lea estos tokens tiene que volver a entrar.
    return this.sesiones.emitir({
      usuarioId: payload.usuarioId,
      tenantId: req.user!.tenantId,
      esAdmin: payload.esAdmin,
      modulos: payload.modulos,
      sucursalId: payload.sucursalId,
      locales: payload.locales,
    });
  }

  /**
   * LAS LECCIONES DE "APRENDE A USARLO" QUE ESTA PERSONA YA VIO, guardadas en el
   * servidor para que la sigan a otro equipo (19-10-2026). Cada uno las suyas:
   * el id sale del token. Van antes de las rutas con `:id`, como `mi-password`.
   */
  @Get('mis-lecciones')
  @PropioUsuario()
  @PermitidoSinPlan()
  @ApiOperation({ summary: 'Las lecciones de Aprende a usarlo que la persona de la sesión ya vio' })
  async misLecciones(@Req() req: { user?: { usuarioId: string } }): Promise<string[]> {
    return (await this.lecciones?.deLaPersona(req.user!.usuarioId)) ?? [];
  }

  @Post('mis-lecciones')
  @PropioUsuario()
  @PermitidoSinPlan()
  @ApiOperation({ summary: 'Anota una lección como vista por la persona de la sesión' })
  async anotarLeccion(@Req() req: { user?: { usuarioId: string } }, @Body() dto: LeccionVistaDto): Promise<string[]> {
    return (await this.lecciones?.anotar(req.user!.usuarioId, dto.parte)) ?? [];
  }

  @Get(':id/acceso')
  @ApiOperation({ summary: '¿Puede el usuario entrar a un módulo? (inactivo no; admin a todo)' })
  verificarAccesoModulo(@Param('id') id: string, @Query('modulo') modulo: string) {
    return this.verificarAcceso.execute({ usuarioId: id, modulo });
  }

  @Post()
  @ApiOperation({ summary: 'Registra un usuario en el tenant' })
  async registrarUsuario(@Body() dto: RegistrarUsuarioDto) {
    // La clave se comprueba EN CLARO, antes de hashearla: después ya no se puede.
    await this.comprobarClave.execute({
      clave: dto.password,
      username: dto.username,
      negocioId: negocioDeLaSesion(),
    });
    const passwordHash = await this.hash.hashear(dto.password);
    return this.registrar.execute({ ...dto, passwordHash });
  }

  @Patch(':id')
  @Auditar({
    que: 'usuario.editado',
    accion: 'editar',
    entidad: 'usuario',
    objetoId: ({ params }) => params.id,
    detalle: (c) => {
      const campos = camposCambiados(c);
      return campos.length > 0 ? `Corrigió los datos de una persona: ${campos.join(', ')}` : 'Corrigió los datos de una persona';
    },
    datos: (c) => ({ campos: camposCambiados(c) }),
  })
  @ApiOperation({ summary: 'Corrige los datos del usuario: nombre, usuario de entrada, correo y local' })
  async corregirUsuario(
    @Param('id') id: string,
    @Body() dto: CorregirUsuarioDto,
    @Req() req: { user?: { usuarioId: string; tenantId: string } },
  ) {
    const { sesionesCortadas, payload } = await this.corregir.execute({ id, ...dto,
      comisionPorcentaje: dto.comisionPorcentaje,
      actorId: req.user?.usuarioId ?? null,
    });
    // CAMBIAR EL LOCAL CORTA LAS SESIONES de esa persona (el token lleva el
    // local). Si el admin se lo cambió a sí mismo, también cortó la sesión con
    // que lo hizo: se le entrega una nueva, ya con el local nuevo, igual que
    // al cambiarse la clave. A otro no se le entrega nada: es de él.
    const esElMismo = uuidCanonico(id) !== null && uuidCanonico(id) === uuidCanonico(req.user?.usuarioId);
    if (!sesionesCortadas || !esElMismo) return undefined;
    return this.sesiones.emitir({
      usuarioId: payload.usuarioId,
      tenantId: req.user!.tenantId,
      esAdmin: payload.esAdmin,
      modulos: payload.modulos,
      sucursalId: payload.sucursalId,
      locales: payload.locales,
    });
  }

  // Activar, desactivar y crear ya quedan en la bitácora por su evento
  // (`usuario.activado`, `usuario.desactivado`, `usuario.creado`): cada acción
  // se anota de una sola forma.
  @Patch(':id/activar')
  @ApiOperation({ summary: 'Activa un usuario desactivado' })
  activarUsuario(@Param('id') id: string) {
    return this.activar.execute({ id });
  }

  @Patch(':id/desactivar')
  @ApiOperation({ summary: 'Desactiva un usuario (el dominio impide dejar al tenant sin admins)' })
  desactivarUsuario(@Param('id') id: string, @Req() req: { user?: { usuarioId: string } }) {
    return this.desactivar.execute({ id, actorId: req.user?.usuarioId ?? null });
  }

  @Patch(':id/promover')
  @Auditar({
    que: 'usuario.promovido',
    accion: 'editar',
    entidad: 'usuario',
    objetoId: ({ params }) => params.id,
    detalle: () => 'Le dio el rol de administrador a una persona',
  })
  @ApiOperation({ summary: 'Promueve al usuario a administrador del tenant' })
  promoverUsuario(@Param('id') id: string) {
    return this.promover.execute({ id });
  }

  @Patch(':id/degradar')
  @Auditar({
    que: 'usuario.degradado',
    accion: 'editar',
    entidad: 'usuario',
    objetoId: ({ params }) => params.id,
    detalle: () => 'Le quitó el rol de administrador a una persona',
  })
  @ApiOperation({ summary: 'Le quita el rol de administrador (no al último admin activo ni al dueño)' })
  degradarUsuario(@Param('id') id: string, @Req() req: { user?: { usuarioId: string } }) {
    return this.degradar.execute({ id, actorId: req.user?.usuarioId ?? null });
  }

  @Patch(':id/otorgar-modulos')
  @Auditar({
    que: 'usuario.permisos',
    accion: 'editar',
    entidad: 'usuario',
    objetoId: ({ params }) => params.id,
    detalle: (c) => `Le dio acceso a una persona: ${modulosEnPalabras(c)}`,
    datos: ({ body }) => ({ otorgados: Array.isArray(body.modulos) ? body.modulos : [] }),
  })
  @ApiOperation({ summary: 'Otorga módulos al usuario (idempotente)' })
  otorgarModulosUsuario(@Param('id') id: string, @Body() dto: ModulosUsuarioDto) {
    return this.otorgarModulos.execute({ id, modulos: dto.modulos });
  }

  @Patch(':id/revocar-modulos')
  @Auditar({
    que: 'usuario.permisos',
    accion: 'editar',
    entidad: 'usuario',
    objetoId: ({ params }) => params.id,
    detalle: (c) => `Le quitó acceso a una persona: ${modulosEnPalabras(c)}`,
    datos: ({ body }) => ({ revocados: Array.isArray(body.modulos) ? body.modulos : [] }),
  })
  @ApiOperation({ summary: 'Revoca módulos del usuario (los ausentes se ignoran)' })
  revocarModulosUsuario(@Param('id') id: string, @Body() dto: ModulosUsuarioDto) {
    return this.revocarModulos.execute({ id, modulos: dto.modulos });
  }

  @Patch(':id/password')
  // Sin `datos`: el cuerpo trae la clave, y la bitácora no la guarda nunca.
  @Auditar({
    que: 'usuario.clave',
    accion: 'editar',
    entidad: 'usuario',
    objetoId: ({ params }) => params.id,
    detalle: () => 'Le puso una clave nueva a una persona',
  })
  @ApiOperation({
    summary: 'Cambia la contraseña del usuario (texto plano; el servidor la hashea). La propia pide la actual',
  })
  async cambiarPasswordUsuario(
    @Param('id') id: string,
    @Body() dto: CambiarPasswordDto,
    @Req() req: { user?: { usuarioId: string; tenantId: string } },
  ) {
    // El bcrypt y la comprobación de la clave viven en el caso de uso: para
    // comprobarla hace falta el usuario (que no lleve su nombre), y recién ahí
    // se conoce. Corta las sesiones abiertas de ese usuario.
    const { payload } = await this.cambiarPassword.execute({
      id,
      password: dto.password,
      negocioId: negocioDeLaSesion(),
      // La del dueño la cambia solo él (19-10-2026).
      actorId: req.user?.usuarioId ?? null,
      // Y si es la propia, con la actual (29-11-2026).
      passwordActual: dto.passwordActual,
    });
    // SI EL ADMIN SE LA CAMBIÓ A SÍ MISMO por esta ruta, también le cortó la
    // sesión con que lo hizo. Se le entrega una nueva, igual que `mi-password`,
    // para que no quede afuera en medio de lo que estaba haciendo. A otro
    // usuario no se le entrega nada: la sesión nueva es de él, no del admin.
    const esElMismo = uuidCanonico(id) !== null && uuidCanonico(id) === uuidCanonico(req.user?.usuarioId);
    if (!esElMismo) return undefined;
    return this.sesiones.emitir({
      usuarioId: payload.usuarioId,
      tenantId: req.user!.tenantId,
      esAdmin: payload.esAdmin,
      modulos: payload.modulos,
      sucursalId: payload.sucursalId,
      locales: payload.locales,
    });
  }
}
