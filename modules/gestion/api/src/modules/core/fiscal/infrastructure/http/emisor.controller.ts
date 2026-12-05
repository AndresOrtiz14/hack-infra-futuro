import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ConsultarEmisorUseCase } from '../../application/emisor/consultar-emisor.use-case';
import { GuardarEmisorUseCase } from '../../application/emisor/guardar-emisor.use-case';
import { GuardarEmisorDto } from './dto/guardar-emisor.dto';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';

/**
 * Datos fiscales del contribuyente que emite, por tenant (§9.2 del plan). El
 * tenant activo lo resuelve el middleware; el repositorio lo lee del
 * `TenantContext`.
 */
@ApiTags('fiscal')
@RequiereModulo('config', 'fiscal')
@Controller('emisor')
export class EmisorController {
  constructor(
    private readonly consultar: ConsultarEmisorUseCase,
    private readonly guardar: GuardarEmisorUseCase,
  ) {}

  @Get()
  @RequiereModulo('config', 'fiscal', 'ventas')
  @ApiOperation({ summary: 'Datos fiscales del tenant activo (null si no los cargó todavía)' })
  consultarEmisor() {
    return this.consultar.execute();
  }

  // Solo un administrador: el RUT, la razón social y la resolución son lo que
  // sale impreso en cada documento ante el SII.
  @Put()
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Carga o reemplaza los datos fiscales del tenant activo' })
  async guardarEmisor(@Body() dto: GuardarEmisorDto) {
    await this.guardar.execute({ ...dto });
    return this.consultar.execute();
  }
}
