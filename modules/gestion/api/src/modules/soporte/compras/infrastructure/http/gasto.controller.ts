import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { tope } from '@shared/infrastructure/nest/topes-de-intentos';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { RegistrarGastoUseCase } from '../../application/gasto/registrar-gasto.use-case';
import { AnularGastoUseCase } from '../../application/gasto/anular-gasto.use-case';
import { ListarGastosPorCategoriaUseCase } from '../../application/gasto/listar-gastos-por-categoria.use-case';
import { ListarGastosUseCase } from '../../application/gasto/listar-gastos.use-case';
import { RegistrarGastoDto } from './dto/registrar-gasto.dto';
import { AnularGastoDto } from './dto/anular-gasto.dto';
import { idDelIntento } from '@shared/infrastructure/id-del-intento';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';

/** Mismo tope por IP que las otras claves de supervisor (`cuenta.controller.ts`). */
const CLAVES_DE_SUPERVISOR_POR_MINUTO = tope(10);

/**
 * Endpoints de gastos del tenant activo (lo resuelve el AuthContextMiddleware).
 * El controller solo traduce HTTP ↔ caso de uso.
 */
@ApiTags('compras')
@RequiereModulo('gastos')
@Controller('gastos')
export class GastoController {
  constructor(
    private readonly registrar: RegistrarGastoUseCase,
    private readonly anular: AnularGastoUseCase,
    private readonly listarPorCategoria: ListarGastosPorCategoriaUseCase,
    private readonly listarTodos: ListarGastosUseCase,
  ) {}

  @Get()
  @ApiOperation({
    summary:
      'Lista los gastos que se ven desde el local activo (los suyos y los generales del negocio; todos en el consolidado), o los de una categoría',
  })
  @ApiQuery({ name: 'categoriaId', required: false, description: 'Id de la categoría de gasto' })
  @ApiQuery({ name: 'desde', required: false, description: 'AAAA-MM-DD, inclusive' })
  @ApiQuery({ name: 'hasta', required: false, description: 'AAAA-MM-DD, inclusive' })
  listar(@Query('categoriaId') categoriaId?: string, @Query('desde') desde?: string, @Query('hasta') hasta?: string) {
    if (categoriaId) {
      return this.listarPorCategoria.execute({ categoriaId });
    }
    return this.listarTodos.execute({ desde: diaDesde(desde, 'desde'), hasta: diaDesde(hasta, 'hasta') });
  }

  @Post()
  @ApiOperation({ summary: 'Registra un gasto ya pagado' })
  registrarGasto(@Body() dto: RegistrarGastoDto) {
    const { claveIdempotencia, sucursalId, ...datos } = dto;
    // Con la clave del intento, el reintento por señal cortada es el mismo gasto.
    return this.registrar.execute({
      ...datos,
      id: idDelIntento('gasto', claveIdempotencia),
      // Dónde está parada la sesión (`null` en "Todos los locales"): el gasto
      // es de ese local salvo que se pague con la caja de otro, que solo se
      // puede desde "Todos los locales".
      localActivo: SucursalContext.filtro(),
      localElegido: sucursalId,
      // Quién lo anota: el de hoy lo anula esa persona sin clave.
      registradoPor: UsuarioContext.actual(),
    });
  }

  @Patch(':id/anular')
  // Puede llevar la clave de un administrador: el mismo tope por IP que las otras.
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: CLAVES_DE_SUPERVISOR_POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Anula un gasto registrado (pide la clave de un admin si es de otro día, si lo anotó otra persona o si su caja ya se cerró)',
  })
  anularGasto(@Param('id') id: string, @Body() dto: AnularGastoDto) {
    return this.anular.execute({ gastoId: id, clave: dto?.clave, usuarioId: UsuarioContext.actual() });
  }
}

/** Un día 'AAAA-MM-DD', o `undefined` si no vino. Uno que no se entiende es un 400, no una lista vacía. */
function diaDesde(valor: string | undefined, nombre: string): string | undefined {
  if (valor === undefined || valor === '') return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) {
    throw new BadRequestException(`"${nombre}" tiene que ser un día AAAA-MM-DD: ${valor}`);
  }
  return valor;
}
