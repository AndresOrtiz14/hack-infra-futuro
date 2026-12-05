import { Controller, Get, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import { ArmarLibroDeGuiasUseCase } from '../../application/dte/armar-libro-de-guias.use-case';

/**
 * EL LIBRO DE GUÍAS DE DESPACHO, desde "Para el contador" (24-10-2026). Es el
 * archivo oficial que el SII pide cuando fiscaliza, firmado con el certificado
 * del negocio; por eso solo un administrador lo saca.
 */
@ApiTags('fiscal')
@RequiereModulo('libro_iva')
@Controller('fiscal/libro-de-guias')
export class LibroDeGuiasController {
  constructor(private readonly armar: ArmarLibroDeGuiasUseCase) {}

  @Get()
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'El libro de guías de despacho del mes, en el XML del SII y firmado' })
  @ApiQuery({ name: 'periodo', example: '2026-10' })
  @ApiQuery({ name: 'folioNotificacion', required: false })
  async libro(@Query('periodo') periodo: string, @Query('folioNotificacion') folio?: string): Promise<StreamableFile> {
    const { nombre, xml } = await this.armar.execute({
      periodo: (periodo ?? '').trim(),
      folioNotificacion: folio === undefined || folio.trim() === '' ? undefined : Number(folio),
      ahora: new Date(),
    });
    return new StreamableFile(Buffer.from(xml, 'latin1'), {
      type: 'application/xml; charset=ISO-8859-1',
      disposition: `attachment; filename="${nombre}"`,
    });
  }
}
