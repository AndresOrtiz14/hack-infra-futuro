import { Body, Controller, Delete, Get, Param, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { BorrarRecetaUseCase } from '../../application/borrar-receta.use-case';
import { DefinirRecetaUseCase } from '../../application/definir-receta.use-case';
import { VerRecetaUseCase } from '../../application/ver-receta.use-case';
import { DefinirRecetaDto } from './dto/receta.dto';

/**
 * La receta, colgada del PRODUCTO.
 *
 * Es la única puerta desde el 19-10-2026, cuando el restaurant salió de
 * HiGestio y con él la ruta de la carta (`/salon/menu/platos/:id/receta`).
 * Pide el módulo `recetas`, que solo exige `inventario`: la usan la panadería
 * (sus insumos bajan al anotar la producción) y cualquier producto que se arma
 * con otros, incluidas las sub recetas que no se venden solas.
 *
 * Al guardar, las unidades se revisan contra las del insumo y el costo de la
 * receta queda en la ficha del producto (ver `DefinirRecetaUseCase`).
 */
@ApiTags('recetas')
@RequiereModulo('recetas')
@Controller('productos/:productoId/receta')
export class RecetaDelProductoController {
  constructor(
    private readonly verReceta: VerRecetaUseCase,
    private readonly definirReceta: DefinirRecetaUseCase,
    private readonly borrarReceta: BorrarRecetaUseCase,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Qué insumos consume el producto, con su costo. `null` si no tiene receta.',
  })
  ver(@Param('productoId') productoId: string) {
    return this.verReceta.execute(productoId);
  }

  @Put()
  @ApiOperation({ summary: 'Define qué consume el producto (reemplaza la receta anterior)' })
  guardar(@Param('productoId') productoId: string, @Body() dto: DefinirRecetaDto) {
    return this.definirReceta.execute({ platoId: productoId, insumos: dto.insumos });
  }

  @Delete()
  @ApiOperation({ summary: 'Saca la receta: el producto deja de descontar insumos' })
  borrar(@Param('productoId') productoId: string) {
    return this.borrarReceta.execute(productoId);
  }
}
