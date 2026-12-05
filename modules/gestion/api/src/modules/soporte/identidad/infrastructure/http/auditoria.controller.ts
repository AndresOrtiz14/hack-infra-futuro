import { BadRequestException, Controller, Get, Param, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags, ApiBearerAuth } from '@nestjs/swagger';
import { finDelDiaChileno, inicioDelDiaChileno } from '@shared/domain/dia-chileno';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { JwtGuard } from '../nest/guards/jwt.guard';
import { AdminGuard } from '../nest/guards/admin.guard';
import { ListarAuditoriaObjetoUseCase } from '../../application/auditoria/listar-auditoria-objeto.use-case';
import { ListarBitacoraUseCase } from '../../application/auditoria/listar-bitacora.use-case';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';

/**
 * Endpoints de la bitácora de auditoría del tenant activo (lo resuelve el
 * AuthContextMiddleware). Es append-only: solo se consulta, nunca se edita ni se
 * borra (RN-12). El controller solo traduce HTTP ↔ caso de uso.
 *
 * DE ACÁ SOLO SE LEE, y no es un olvido. Hasta el 16-09-2026 existía un
 * `POST /auditoria` que dejaba a cualquier usuario con sesión escribir en la
 * bitácora lo que quisiera: quién hizo qué, cuándo y sobre qué objeto, todo
 * dicho por el cliente. Una bitácora que el auditado puede escribir no prueba
 * nada, y ninguna pantalla lo llamaba. La escritura queda para el servidor, con
 * `RegistrarAccionAuditoriaUseCase`, que sigue provisto en el módulo para que
 * la llame el código que sí sabe qué pasó (anular una venta, cambiar un precio,
 * abrir la caja) en vez de creerle al que la reporta.
 */
@ApiTags('identidad')
@ApiBearerAuth()
@UseGuards(JwtGuard)
@RequiereModulo('auditoria')
@Controller('auditoria')
export class AuditoriaController {
  constructor(
    private readonly listarPorObjeto: ListarAuditoriaObjetoUseCase,
    private readonly listarBitacora: ListarBitacoraUseCase,
  ) {}

  /**
   * LA BITÁCORA ENTERA, SOLO PARA EL ADMIN (decisión del 18-10). El historial
   * de una ficha lo ve quien tenga el módulo; lo que hizo cada persona del
   * negocio, día por día, es del dueño.
   *
   * Muestra lo del local en que el admin está parado; desde "Todos los
   * locales" ve todo y puede elegir uno con `sucursalId`. Estando en un local,
   * `sucursalId` se ignora: lo que manda es dónde está parado, igual que en el
   * resto del sistema.
   */
  @Get()
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'La bitácora del negocio, lo último primero, por páginas (solo admin)' })
  @ApiQuery({ name: 'desde', required: false, description: 'YYYY-MM-DD (día chileno) o instante ISO' })
  @ApiQuery({ name: 'hasta', required: false, description: 'YYYY-MM-DD (día chileno) o instante ISO' })
  @ApiQuery({ name: 'usuarioId', required: false })
  @ApiQuery({ name: 'que', required: false, description: "Clave exacta ('caja.retiro') o grupo ('caja')" })
  @ApiQuery({ name: 'sucursalId', required: false, description: 'Solo desde "Todos los locales"' })
  @ApiQuery({ name: 'cursor', required: false, description: 'El `siguiente` de la página anterior' })
  @ApiQuery({ name: 'limite', required: false })
  listar(
    @Query('desde') desde?: string,
    @Query('hasta') hasta?: string,
    @Query('usuarioId') usuarioId?: string,
    @Query('que') que?: string,
    @Query('sucursalId') sucursalId?: string,
    @Query('cursor') cursor?: string,
    @Query('limite') limite?: string,
  ) {
    if (usuarioId && !UUID.test(usuarioId)) {
      throw new BadRequestException('La persona elegida no es válida');
    }
    if (sucursalId && !UUID.test(sucursalId)) {
      throw new BadRequestException('El local elegido no es válido');
    }
    return this.listarBitacora.execute({
      desde: desde ? instante(desde, 'inicio') : undefined,
      hasta: hasta ? instante(hasta, 'fin') : undefined,
      usuarioId: usuarioId || undefined,
      que: que || undefined,
      sucursalId: SucursalContext.filtro() ?? (sucursalId || undefined),
      cursor: cursor || undefined,
      limite: limite ? Number(limite) || undefined : undefined,
    });
  }

  @Get(':entidad/:objetoId')
  @ApiOperation({ summary: 'Lista el historial de auditoría de un objeto puntual' })
  listarAuditoriaObjeto(@Param('entidad') entidad: string, @Param('objetoId') objetoId: string) {
    return this.listarPorObjeto.execute({ entidad, objetoId });
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Un día suelto es el día chileno entero; un instante ISO, tal cual. */
function instante(texto: string, borde: 'inicio' | 'fin'): Date {
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(texto)
    ? borde === 'inicio'
      ? inicioDelDiaChileno(texto)
      : finDelDiaChileno(texto)
    : new Date(texto);
  if (Number.isNaN(fecha.getTime())) {
    throw new BadRequestException('La fecha no se entiende. Usa el formato AAAA-MM-DD.');
  }
  return fecha;
}
