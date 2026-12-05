import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { RevisarComoSeReponeUseCase } from '../../application/revisar-como-se-repone.use-case';
import { ListarProductosConRecetaUseCase } from '../../application/listar-productos-con-receta.use-case';
import { ListarInsumosDeRecetasUseCase } from '../../application/listar-insumos-de-recetas.use-case';

/**
 * Las preguntas sobre las recetas del negocio entero: cuáles hay y a quiénes
 * hay que preguntarles cómo se reponen. Cuelgan de `/recetas` y no de
 * `/productos/:id/receta` porque no son de un producto.
 */
@ApiTags('recetas')
@RequiereModulo('recetas')
@Controller('recetas')
export class RevisionDeRecetasController {
  constructor(
    private readonly revisar: RevisarComoSeReponeUseCase,
    private readonly listar: ListarProductosConRecetaUseCase,
    private readonly insumos: ListarInsumosDeRecetasUseCase,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Productos que tienen receta cargada, por nombre' })
  conReceta() {
    return this.listar.execute();
  }

  /** Va antes de cualquier ruta con parámetro, por el orden en que Nest las resuelve. */
  @Get('insumos')
  @ApiOperation({
    summary: 'Los productos que se usan como insumo y no tienen receta propia: lo que se compra, no lo que se produce',
  })
  insumosDeLasRecetas() {
    return this.insumos.execute();
  }

  @Get('para-revisar')
  @ApiOperation({
    summary: 'Productos con receta y ficha de stock a la vez, sin ninguna producción registrada',
  })
  paraRevisar() {
    return this.revisar.execute();
  }
}
