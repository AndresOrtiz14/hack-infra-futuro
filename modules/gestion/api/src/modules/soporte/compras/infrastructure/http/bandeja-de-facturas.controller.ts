import { Controller, Get, Param, Patch } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { VerLaBandejaUseCase } from '../../application/bandeja/ver-la-bandeja.use-case';
import { ArchivoDeLaBandejaUseCase } from '../../application/bandeja/archivo-de-la-bandeja.use-case';
import { DescartarDeLaBandejaUseCase } from '../../application/bandeja/descartar-de-la-bandeja.use-case';
import { bytesDelTexto } from './xml-del-archivo';

/**
 * Las facturas que llegaron a la casilla del negocio. Se revisan y se cargan con
 * los mismos `xml/leer` y `xml/cargar` que el archivo que se sube a mano: acá
 * solo se ven, se baja el archivo y se descarta lo que no va.
 */
@ApiTags('compras')
@RequiereModulo('gastos')
@Controller('facturas-compra/bandeja')
export class BandejaDeFacturasController {
  constructor(
    private readonly ver: VerLaBandejaUseCase,
    private readonly archivo: ArchivoDeLaBandejaUseCase,
    private readonly descartar: DescartarDeLaBandejaUseCase,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Lo que llegó a la casilla de facturas, y la dirección de la casilla' })
  listar() {
    return this.ver.execute();
  }

  @Get(':id/archivo')
  @ApiOperation({ summary: 'El XML de un documento de la bandeja, en base64 y tal cual llegó' })
  async archivoDe(@Param('id') id: string) {
    const { nombreArchivo, xml } = await this.archivo.execute(id);
    return { nombreArchivo, archivo: bytesDelTexto(xml).toString('base64') };
  }

  @Patch(':id/descartar')
  @ApiOperation({ summary: 'Saca un documento de la bandeja sin borrarlo' })
  descartarDe(@Param('id') id: string) {
    return this.descartar.execute(id);
  }
}
