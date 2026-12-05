import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import {
  ListarEnvasesEnPoderMioUseCase,
  RegistrarMovimientoDeEnvasesUseCase,
} from '../../application/envases/envases-proveedor.use-cases';
import { RegistrarEnvasesProveedorDto } from './dto/registrar-envases-proveedor.dto';

/**
 * LOS CAJONES QUE LE DEBO A LA FERIA.
 *
 * Inverso del envase retornable de la botillería: acá no se le cobra a nadie,
 * pero los cajones que no vuelven se pagan igual.
 */
@ApiTags('compras')
@RequiereModulo('gastos')
@Controller('envases-proveedor')
export class EnvasesProveedorController {
  constructor(
    private readonly registrar: RegistrarMovimientoDeEnvasesUseCase,
    private readonly listar: ListarEnvasesEnPoderMioUseCase,
  ) {}

  @Get()
  @ApiOperation({ summary: 'A quién le debes cajones hoy, sobre todo el historial' })
  saldos() {
    return this.listar.execute();
  }

  @Post()
  @ApiOperation({ summary: 'Anota los cajones que te dejaron y los que devolviste en el viaje' })
  registrarMovimiento(@Body() dto: RegistrarEnvasesProveedorDto) {
    return this.registrar.execute({ ...dto, nota: dto.nota ?? null });
  }
}
