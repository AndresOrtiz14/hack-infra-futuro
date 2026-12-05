import { Body, Controller, Get, HttpCode, NotFoundException, Param, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ConsultarCodigoBarrasUseCase } from '../../application/consultar-codigo-barras.use-case';
import { RegistrarCodigoBarrasUseCase } from '../../application/registrar-codigo-barras.use-case';
import { RegistrarCodigoBarrasDto } from './dto/registrar-codigo-barras.dto';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';

/**
 * Diccionario global de códigos de barras (autenticado, compartido entre
 * tenants a propósito — ver el contrato de privacidad en el dominio).
 */
@ApiTags('codigos-barras')
@RequiereModulo('inventario', 'ventas')
@Controller('codigos-barras')
export class CodigoBarrasController {
  constructor(
    private readonly consultar: ConsultarCodigoBarrasUseCase,
    private readonly registrar: RegistrarCodigoBarrasUseCase,
  ) {}

  @Get(':ean')
  @ApiOperation({ summary: 'Busca un EAN: base propia primero, Open Food Facts de respaldo (cacheado)' })
  async consultarEan(@Param('ean') ean: string) {
    const registro = await this.consultar.execute(ean);
    if (registro == null) {
      throw new NotFoundException(`No conocemos el código ${ean}`);
    }
    return registro;
  }

  @Post()
  @HttpCode(204)
  @ApiOperation({ summary: 'Alimenta la base comunitaria (se llama al crear un producto con EAN)' })
  registrarEan(@Body() dto: RegistrarCodigoBarrasDto) {
    return this.registrar.execute({ ean: dto.ean, nombre: dto.nombre, marca: dto.marca ?? null });
  }
}
