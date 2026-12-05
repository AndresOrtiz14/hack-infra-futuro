import { Body, Controller, Delete, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ListarCategoriasUseCase } from '../../application/categoria/listar-categorias.use-case';
import { CrearCategoriaUseCase } from '../../application/categoria/crear-categoria.use-case';
import { EliminarCategoriaUseCase } from '../../application/categoria/eliminar-categoria.use-case';
import { CrearCategoriaDto } from './dto/crear-categoria.dto';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';

/**
 * Endpoints de las categorías de caja del tenant activo. El controller solo
 * traduce HTTP ↔ caso de uso. Sin clave ni rol especial: categorizar es
 * ordenar el mueble, no mover plata.
 */
@ApiTags('tesoreria')
@RequiereModulo('tesoreria')
@Controller('categorias-de-caja')
export class CategoriaDeCajaController {
  constructor(
    private readonly listar: ListarCategoriasUseCase,
    private readonly crear: CrearCategoriaUseCase,
    private readonly eliminar: EliminarCategoriaUseCase,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Las categorías del negocio (siembra las predefinidas la primera vez)' })
  listarCategorias() {
    return this.listar.execute();
  }

  @Post()
  @ApiOperation({ summary: 'Crea una categoría propia (nombre único en el negocio)' })
  crearCategoria(@Body() dto: CrearCategoriaDto) {
    return this.crear.execute({ nombre: dto.nombre });
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Elimina una categoría propia; sus cuentas quedan sin categoría' })
  async eliminarCategoria(@Param('id') id: string) {
    await this.eliminar.execute({ categoriaId: id });
  }
}
