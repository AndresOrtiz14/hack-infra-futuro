import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { RegistrarProveedorUseCase } from '../../application/proveedor/registrar-proveedor.use-case';
import { ActualizarProveedorUseCase } from '../../application/proveedor/actualizar-proveedor.use-case';
import { DesactivarProveedorUseCase } from '../../application/proveedor/desactivar-proveedor.use-case';
import { ListarProveedoresActivosUseCase } from '../../application/proveedor/listar-proveedores-activos.use-case';
import { ReactivarProveedorUseCase } from '../../application/proveedor/reactivar-proveedor.use-case';
import { RegistrarProveedorDto } from './dto/registrar-proveedor.dto';
import { ActualizarProveedorDto } from './dto/actualizar-proveedor.dto';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { SaldosPorProveedorUseCase } from '../../application/proveedor/saldos-por-proveedor.use-case';

/**
 * Endpoints de proveedores del tenant activo (lo resuelve el AuthContextMiddleware).
 * El controller solo traduce HTTP ↔ caso de uso.
 */
@ApiTags('compras')
@RequiereModulo('gastos')
@Controller('proveedores')
export class ProveedorController {
  constructor(
    private readonly registrar: RegistrarProveedorUseCase,
    private readonly actualizar: ActualizarProveedorUseCase,
    private readonly desactivar: DesactivarProveedorUseCase,
    private readonly listar: ListarProveedoresActivosUseCase,
    private readonly reactivar: ReactivarProveedorUseCase,
    private readonly saldos: SaldosPorProveedorUseCase,
  ) {}

  /** Cuánto se le debe a cada proveedor y qué vence esta semana. Va antes de `:id`. */
  @Get('saldos')
  @ApiOperation({ summary: 'Lo que se le debe a cada proveedor, con lo vencido y lo que vence esta semana' })
  saldosPorProveedor() {
    return this.saldos.execute(new Date());
  }

  @Get()
  @ApiOperation({ summary: 'Lista los proveedores activos del tenant (y los quitados si se pide)' })
  @ApiQuery({
    name: 'incluirQuitados',
    required: false,
    description: "'true' trae también los quitados, con activo en false",
  })
  listarActivos(@Query('incluirQuitados') incluirQuitados?: string) {
    return this.listar.execute({ incluirQuitados: incluirQuitados === 'true' });
  }

  @Post()
  @ApiOperation({ summary: 'Registra un proveedor' })
  registrarProveedor(@Body() dto: RegistrarProveedorDto) {
    return this.registrar.execute({ ...dto });
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Actualiza los datos de un proveedor' })
  actualizarProveedor(@Param('id') id: string, @Body() dto: ActualizarProveedorDto) {
    return this.actualizar.execute({ id, ...dto });
  }

  @Patch(':id/desactivar')
  @ApiOperation({ summary: 'Desactiva un proveedor' })
  desactivarProveedor(@Param('id') id: string) {
    return this.desactivar.execute({ id });
  }

  @Patch(':id/activar')
  @ApiOperation({ summary: 'Vuelve a poner en la lista a un proveedor quitado' })
  activarProveedor(@Param('id') id: string) {
    return this.reactivar.execute({ id });
  }
}
