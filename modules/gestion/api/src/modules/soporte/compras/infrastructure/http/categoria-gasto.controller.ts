import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CrearCategoriaGastoUseCase } from '../../application/categoria-gasto/crear-categoria-gasto.use-case';
import { RenombrarCategoriaGastoUseCase } from '../../application/categoria-gasto/renombrar-categoria-gasto.use-case';
import { ActivarCategoriaGastoUseCase } from '../../application/categoria-gasto/activar-categoria-gasto.use-case';
import { DesactivarCategoriaGastoUseCase } from '../../application/categoria-gasto/desactivar-categoria-gasto.use-case';
import { ListarCategoriasActivasUseCase } from '../../application/categoria-gasto/listar-categorias-activas.use-case';
import { CrearCategoriaGastoDto } from './dto/crear-categoria-gasto.dto';
import { RenombrarCategoriaGastoDto } from './dto/renombrar-categoria-gasto.dto';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';

/**
 * Endpoints de categorías de gasto del tenant activo (lo resuelve el
 * AuthContextMiddleware). El controller solo traduce HTTP ↔ caso de uso.
 */
@ApiTags('compras')
@RequiereModulo('gastos')
@Controller('categorias-gasto')
export class CategoriaGastoController {
  constructor(
    private readonly crear: CrearCategoriaGastoUseCase,
    private readonly renombrar: RenombrarCategoriaGastoUseCase,
    private readonly activar: ActivarCategoriaGastoUseCase,
    private readonly desactivar: DesactivarCategoriaGastoUseCase,
    private readonly listar: ListarCategoriasActivasUseCase,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Lista las categorías de gasto activas del tenant' })
  listarActivas() {
    return this.listar.execute();
  }

  @Post()
  @ApiOperation({ summary: 'Crea una categoría de gasto' })
  crearCategoria(@Body() dto: CrearCategoriaGastoDto) {
    return this.crear.execute({ ...dto });
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Renombra una categoría de gasto' })
  renombrarCategoria(@Param('id') id: string, @Body() dto: RenombrarCategoriaGastoDto) {
    return this.renombrar.execute({ id, ...dto });
  }

  @Patch(':id/activar')
  @ApiOperation({ summary: 'Activa una categoría de gasto' })
  activarCategoria(@Param('id') id: string) {
    return this.activar.execute({ id });
  }

  @Patch(':id/desactivar')
  @ApiOperation({ summary: 'Desactiva una categoría de gasto' })
  desactivarCategoria(@Param('id') id: string) {
    return this.desactivar.execute({ id });
  }
}
