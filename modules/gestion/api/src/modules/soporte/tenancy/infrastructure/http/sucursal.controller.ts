import { Body, Controller, Get, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { LocalesAbiertos } from '@shared/infrastructure/nest/locales-abiertos.cache';
import {
  ModuloLibre,
  RequiereModulo,
} from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import { Auditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { campo, texto } from '@modules/identidad/infrastructure/nest/auditoria/textos';
import { AbrirSucursalUseCase } from '../../application/sucursal/abrir-sucursal.use-case';
import { ListarSucursalesUseCase } from '../../application/sucursal/listar-sucursales.use-case';
import { CorregirSucursalUseCase } from '../../application/sucursal/corregir-sucursal.use-case';
import { CambiarEstadoSucursalUseCase } from '../../application/sucursal/cambiar-estado-sucursal.use-case';
import { AbrirSucursalDto } from './dto/abrir-sucursal.dto';
import { CorregirSucursalDto } from './dto/corregir-sucursal.dto';

/**
 * Los locales del negocio.
 *
 * Listar NO exige el módulo de configuración: cualquiera que venda necesita
 * saber en qué local está parado, y el selector de sucursal vive en el layout
 * de toda la app. Abrir, corregir y cerrar sí son de configuración.
 */
@ApiTags('tenancy')
@Controller('sucursales')
export class SucursalController {
  constructor(
    private readonly abrir: AbrirSucursalUseCase,
    private readonly listar: ListarSucursalesUseCase,
    private readonly corregir: CorregirSucursalUseCase,
    private readonly cambiarEstado: CambiarEstadoSucursalUseCase,
    /** La lista con que se revisa el local que elige el admin: se olvida al abrir o cerrar uno. */
    private readonly localesAbiertos: LocalesAbiertos,
  ) {}

  @Get()
  @RequiereModulo('dashboard', 'ventas', 'tesoreria', 'inventario', 'config')
  @ApiOperation({ summary: 'Los locales del negocio (con ?activas=true, solo los abiertos)' })
  @ApiQuery({ name: 'activas', required: false })
  listarSucursales(@Query('activas') activas?: string) {
    return this.listar.execute({ soloActivas: activas === 'true' });
  }

  /**
   * En qué local está parada la sesión, y entre cuáles puede moverse.
   *
   * Lo consume el selector del front: sin esto no hay forma de saber si el
   * usuario está atado a un local o puede elegir. Va antes de `:id` por el
   * mismo motivo que `/deudores` en cuentas corrientes: Nest resuelve por orden.
   *
   * NO SE GATEA POR MÓDULO: es la cáscara de la app, no una pantalla. Lo pide
   * la barra de arriba en cada sesión, y devuelve dónde está parado EL PROPIO
   * usuario y entre qué locales puede moverse, que ya lo decide el alcance de
   * su sesión. Listaba cinco módulos a mano y cada módulo nuevo lo volvía a
   * romper: el cocinero con `cocina` y nada más se quedaba sin selector de
   * local por una ruta que no es de nadie en particular.
   */
  @Get('activa')
  @ModuloLibre()
  @ApiOperation({ summary: 'El local activo de la sesión y si se puede cambiar' })
  async sucursalActiva() {
    const alcance = SucursalContext.actual();
    const abiertas = await this.listar.execute({ soloActivas: true });
    // Puede elegir quien NO tiene local asignado: el admin, esté mirando el
    // consolidado o parado en un local que eligió él. El vendedor ve el suyo y
    // nada más, así que ofrecerle un selector sería ofrecerle un error.
    const puedeElegir = SucursalContext.puedeElegirLocal();
    // FALTA ASIGNARLE SU LOCAL: no es administrador, nadie le asignó uno y el
    // negocio tiene más de un local abierto, así que trabaja en la casa
    // matriz mientras tanto. Con un solo local no falta nada: la casa matriz
    // es su local.
    const localPorAsignar = alcance !== null && alcance.tipo === 'una' && alcance.asumido === true && abiertas.length > 1;
    // QUIEN TRABAJA EN VARIOS LOCALES (24-10-2026) elige entre los suyos, pero
    // no ve "Todos los locales": eso sigue siendo del administrador.
    const puedeVerTodos = SucursalContext.puedeVerTodos();
    const elegibles = SucursalContext.elegibles();
    return {
      alcance: alcance?.tipo ?? 'consolidado',
      sucursalId: alcance !== null && alcance.tipo === 'una' ? alcance.sucursalId : null,
      puedeElegir,
      puedeVerTodos,
      localPorAsignar,
      // EL LOCAL QUE PIDIÓ NO VALE: es de otra empresa o ya se cerró, y por
      // eso está mirando todos los locales. El front lo olvida al leer esto.
      localNoValido: alcance !== null && alcance.tipo === 'consolidado' && alcance.localNoValido === true,
      disponibles:
        elegibles !== null
          ? abiertas.filter((s) => elegibles.includes(s.id.toLowerCase()))
          : puedeElegir
            ? abiertas
            : abiertas.filter((s) => alcance !== null && alcance.tipo === 'una' && s.id === alcance.sucursalId),
    };
  }

  @Post()
  @RequiereModulo('config')
  // Abrir y cerrar locales cambia lo que se paga y quién puede vender: solo un
  // administrador, no cualquiera con permiso de Configuración (19-10-2026).
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Abre un local nuevo (respeta el tope de sucursales del plan)' })
  async abrirSucursal(@Body() dto: AbrirSucursalDto) {
    const tenantId = TenantContext.currentTenantId();
    const abierta = await this.abrir.execute({ tenantId, ...dto });
    this.localesAbiertos.olvidar(tenantId);
    return abierta;
  }

  @Patch(':id')
  @RequiereModulo('config')
  // Re-auditoría del 19-10: el código SII del local va en cada documento, y
  // corregirlo, cerrar o reabrir un local no quedaba en la bitácora.
  @Auditar({
    que: 'local.corregido',
    accion: 'editar',
    entidad: 'sucursal',
    objetoId: ({ params }) => params.id,
    detalle: ({ body, respuesta }) => {
      const cambios = [
        body.nombre !== undefined ? `nombre "${texto(body.nombre)}"` : '',
        body.codigoSii !== undefined ? `código SII ${texto(body.codigoSii) || 'sin código'}` : '',
        body.direccion !== undefined ? 'dirección' : '',
        body.comuna !== undefined ? 'comuna' : '',
        body.horaDeCierre !== undefined ? 'hora de cierre' : '',
      ].filter((c) => c !== '');
      return `Corrigió el local${cambios.length > 0 ? `: ${cambios.join(', ')}` : ''}${
        campo(respuesta, 'conClaveDeAdmin') === true ? ', con clave de administrador' : ''
      }`;
    },
    datos: ({ body }) => ({
      nombre: body.nombre ?? undefined,
      codigoSii: body.codigoSii,
      direccion: body.direccion,
      comuna: body.comuna,
      horaDeCierre: body.horaDeCierre,
    }),
  })
  @ApiOperation({ summary: 'Corrige los datos del local' })
  async corregirSucursal(
    @Param('id') id: string,
    @Body() dto: CorregirSucursalDto,
    @Req() req: { user?: { esAdmin?: boolean } },
  ) {
    // El código SII lo cambia un administrador, o con su clave (24-10-2026).
    return this.corregir.execute({ id, ...dto, esAdmin: req.user?.esAdmin === true });
  }

  @Patch(':id/cerrar')
  @RequiereModulo('config')
  // Abrir y cerrar locales cambia lo que se paga y quién puede vender: solo un
  // administrador, no cualquiera con permiso de Configuración (19-10-2026).
  @UseGuards(AdminGuard)
  @Auditar({
    que: 'local.cerrado',
    accion: 'estado',
    entidad: 'sucursal',
    objetoId: ({ params }) => params.id,
    detalle: ({ body }) => {
      const aunque = [
        body.aunConStock === true ? 'le quedaba mercadería' : null,
        body.aunConPlata === true ? 'le quedaba plata en la caja' : null,
      ].filter((x) => x !== null);
      return aunque.length > 0 ? `Cerró un local aunque ${aunque.join(' y ')}` : 'Cerró un local';
    },
    datos: ({ body }) => ({ aunConStock: body.aunConStock === true, aunConPlata: body.aunConPlata === true }),
  })
  @ApiOperation({ summary: 'Cierra el local sin borrar su historial (la casa matriz no se cierra)' })
  async cerrarSucursal(
    @Param('id') id: string,
    @Body('aunConStock') aunConStock?: boolean,
    @Body('aunConPlata') aunConPlata?: boolean,
  ) {
    const tenantId = TenantContext.currentTenantId();
    // `aunConStock` / `aunConPlata`: ya se le avisó que quedaba mercadería o
    // plata en su caja, y lo cierra igual.
    await this.cambiarEstado.execute({
      tenantId,
      id,
      abrir: false,
      aunConStock: aunConStock === true,
      aunConPlata: aunConPlata === true,
    });
    this.localesAbiertos.olvidar(tenantId);
  }

  @Patch(':id/abrir')
  @RequiereModulo('config')
  // Abrir y cerrar locales cambia lo que se paga y quién puede vender: solo un
  // administrador, no cualquiera con permiso de Configuración (19-10-2026).
  @UseGuards(AdminGuard)
  @Auditar({
    que: 'local.reabierto',
    accion: 'estado',
    entidad: 'sucursal',
    objetoId: ({ params }) => params.id,
    detalle: () => 'Reabrió un local',
  })
  @ApiOperation({ summary: 'Reabre un local cerrado (cuenta contra el tope del plan)' })
  async reabrirSucursal(@Param('id') id: string) {
    const tenantId = TenantContext.currentTenantId();
    await this.cambiarEstado.execute({ tenantId, id, abrir: true });
    this.localesAbiertos.olvidar(tenantId);
  }
}
