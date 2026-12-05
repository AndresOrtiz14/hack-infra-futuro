import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { ListarTerminalesUseCase } from '../../application/terminales/listar-terminales.use-case';
import { CrearTerminalUseCase } from '../../application/terminales/crear-terminal.use-case';
import { EditarTerminalUseCase } from '../../application/terminales/editar-terminal.use-case';
import { ProbarTerminalUseCase } from '../../application/terminales/probar-terminal.use-case';
import { CrearTerminalDto } from './dto/crear-terminal.dto';
import { EditarTerminalDto } from './dto/editar-terminal.dto';

/**
 * LAS MÁQUINAS DEL NEGOCIO. Listarlas lo hace quien vende o quien lleva la caja
 * (el punto de venta elige la suya); conectarlas, editarlas y probarlas, solo
 * un administrador (M2-RF9, M6-RF3).
 */
@ApiTags('pagos')
@RequiereModulo('ventas', 'tesoreria')
@Controller('pagos-pos/terminales')
export class TerminalesPosController {
  constructor(
    private readonly listar: ListarTerminalesUseCase,
    private readonly crear: CrearTerminalUseCase,
    private readonly editar: EditarTerminalUseCase,
    private readonly probar: ProbarTerminalUseCase,
  ) {}

  @Get()
  @ApiQuery({ name: 'sucursalId', required: false, description: 'Solo las de ese local' })
  @ApiOperation({ summary: 'Las máquinas del negocio (sin credenciales)' })
  listarTerminales(@Query('sucursalId') sucursalId?: string) {
    return this.listar.execute({ sucursalId: typeof sucursalId === 'string' && sucursalId !== '' ? sucursalId : undefined });
  }

  @Post()
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Conecta una máquina: conexión, serie, nombre y local; crea la cuenta del local si falta' })
  crearTerminal(@Body() dto: CrearTerminalDto) {
    return this.crear.execute({ ...dto });
  }

  @Patch(':id')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Edita, apaga o vuelve a prender una máquina' })
  editarTerminal(@Param('id') id: string, @Body() dto: EditarTerminalDto) {
    return this.editar.execute({ terminalId: id, ...dto });
  }

  @Post(':id/prueba')
  @HttpCode(200)
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Prueba la máquina: Mercado Pago confirma su modo; TUU manda un cobro de prueba' })
  probarTerminal(@Param('id') id: string) {
    return this.probar.execute({ terminalId: id });
  }
}
