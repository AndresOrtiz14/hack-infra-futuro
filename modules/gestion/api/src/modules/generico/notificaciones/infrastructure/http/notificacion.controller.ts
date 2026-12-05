import { Body, Controller, Get, Param, Post, Query, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import type { TokenAcceso } from '@modules/identidad/domain/value-objects/token-acceso.vo';
import { CrearNotificacionUseCase } from '../../application/crear-notificacion.use-case';
import { ListarNoLeidasUseCase } from '../../application/listar-no-leidas.use-case';
import { MarcarNotificacionLeidaUseCase } from '../../application/marcar-notificacion-leida.use-case';
import { MarcarTodasLeidasUseCase } from '../../application/marcar-todas-leidas.use-case';
import { CrearNotificacionDto } from './dto/crear-notificacion.dto';
import { PaginaDeAvisosDto } from './dto/pagina-de-avisos.dto';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import { ModuloLibre } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { PermitidoSinPlan } from '@shared/infrastructure/nest/permitido-sin-plan.decorator';

/**
 * Endpoints de notificaciones internas del tenant activo (lo resuelve el
 * AuthContextMiddleware). El controller solo traduce HTTP ↔ caso de uso.
 *
 * De quién es la bandeja lo dice el TOKEN, no la petición: antes el
 * `usuarioId` venía en el query o en el body, y cualquiera del negocio podía
 * leer y marcar como vistas las notificaciones de otro (#88). El front todavía
 * lo manda; el `ValidationPipe` (whitelist) lo descarta sin error.
 */
@ApiTags('notificaciones')
// Cada usuario ve SUS notificaciones y las de todo el tenant: no es una
// pantalla que se contrate, la usa todo el que entra.
@ModuloLibre()
@Controller('notificaciones')
export class NotificacionController {
  constructor(
    private readonly crear: CrearNotificacionUseCase,
    private readonly listarNoLeidas: ListarNoLeidasUseCase,
    private readonly marcarLeida: MarcarNotificacionLeidaUseCase,
    private readonly marcarTodasLeidas: MarcarTodasLeidasUseCase,
  ) {}

  @Post()
  // Crea avisos para otros usuarios: solo el dueño. Los avisos automáticos no
  // pasan por acá, los crean los handlers de eventos llamando al caso de uso.
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Crea una notificación interna del tenant (solo administrador)' })
  crearNotificacion(@Body() dto: CrearNotificacionDto) {
    return this.crear.execute({ tenantId: TenantContext.currentTenantId(), ...dto });
  }

  @Get()
  @ApiOperation({
    summary: 'Las no leídas del usuario de la sesión (incluye las del tenant), las 50 más nuevas',
  })
  listarNoLeidasDeUsuario(@Req() req: ConSesion) {
    return this.listarNoLeidas.execute(lectorDeLaSesion(req));
  }

  /**
   * LA CAMPANA CON TOPE (29-11-2026, #146): las más nuevas y cuántas hay sin
   * leer en total, para que la pantalla diga "y 120 más" y pida las que siguen.
   */
  @Get('pagina')
  @ApiOperation({ summary: 'Las no leídas más nuevas, con tope, y cuántas hay en total' })
  paginaDeNoLeidas(@Query() dto: PaginaDeAvisosDto, @Req() req: ConSesion) {
    return this.listarNoLeidas.pagina({ ...lectorDeLaSesion(req), limite: dto.limite, saltar: dto.saltar });
  }

  @Post(':id/leer')
  // Leer el aviso "tu plan venció" no puede exigir tener el plan al día (O2-RF4).
  @PermitidoSinPlan()
  @ApiOperation({ summary: 'Marca como leída una notificación del usuario de la sesión o del tenant' })
  marcarNotificacionLeida(@Param('id') id: string, @Req() req: ConSesion) {
    return this.marcarLeida.execute({ id, ...lectorDeLaSesion(req) });
  }

  @Post('leer-todas')
  @PermitidoSinPlan()
  @ApiOperation({ summary: 'Marca como leídas todas las notificaciones visibles para el usuario de la sesión' })
  marcarTodasComoLeidas(@Req() req: ConSesion) {
    return this.marcarTodasLeidas.execute(lectorDeLaSesion(req));
  }
}

/** El `JwtGuard` ya exige token; esto cubre un token sin usuario, que no tiene bandeja. */
function usuarioDeLaSesion(): string {
  const usuarioId = UsuarioContext.actual();
  if (usuarioId === null) {
    throw new UnauthorizedException('La sesión no tiene un usuario');
  }
  return usuarioId;
}

interface ConSesion {
  user?: TokenAcceso;
}

/**
 * Quién mira y desde dónde: si administra sale del token, y el local, del
 * alcance de la request (el local asignado manda sobre el elegido; mirando
 * "Todos" no hay local y se ven los de todos).
 */
function lectorDeLaSesion(req: ConSesion): { usuarioId: string; esAdmin: boolean; sucursalId: string | null } {
  const alcance = SucursalContext.actual();
  return {
    usuarioId: usuarioDeLaSesion(),
    esAdmin: req.user?.esAdmin === true,
    sucursalId: alcance !== null && alcance.tipo === 'una' ? alcance.sucursalId : null,
  };
}
