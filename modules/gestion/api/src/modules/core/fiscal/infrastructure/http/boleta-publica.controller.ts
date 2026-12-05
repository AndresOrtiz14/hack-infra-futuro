import { Controller, Get, NotFoundException, Param, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { Public } from '@shared/infrastructure/nest/public.decorator';
import {
  BUSQUEDAS_DE_BOLETA_POR_MINUTO,
  CONSULTAS_PUBLICAS_POR_MINUTO,
  TopePorIp,
} from '@shared/infrastructure/nest/tope-por-ip';
import { BoletaPublicaQuery, BoletaPublica } from '../persistence/typeorm/boleta-publica.query';

/**
 * LA URL PÚBLICA DE CONSULTA DE LA BOLETA (punto 2.12 del plan del set).
 *
 * Es requisito de la declaración de cumplimiento ante el SII: el comprador que
 * recibe una boleta electrónica tiene que poder verla, y no es usuario del
 * sistema ni lo va a ser — por eso la ruta es pública, sin sesión y sin
 * subdominio.
 *
 * La seguridad es la llave, no la puerta: el UUID del documento no se puede
 * enumerar, así que tener el enlace equivale a tener el papel. Lo que se
 * muestra es EL DOCUMENTO tal como viajó al SII, nunca datos del negocio.
 */
@ApiTags('publico')
@Controller('publico/boletas')
export class BoletaPublicaController {
  constructor(private readonly boletas: BoletaPublicaQuery) {}

  /**
   * BUSCAR LA BOLETA CON LO QUE TRAE EL PAPEL: el RUT del negocio, el folio, el
   * día y el total. Va ANTES de `:id` para que Nest no lea "buscar" como un
   * identificador. Con tope propio, más corto: ver
   * `BUSQUEDAS_DE_BOLETA_POR_MINUTO`.
   */
  @Public()
  @TopePorIp(BUSQUEDAS_DE_BOLETA_POR_MINUTO)
  @Get('buscar')
  @ApiOperation({ summary: 'Encuentra una boleta con los datos de su papel (RUT del negocio, folio, día y total)' })
  @ApiQuery({ name: 'rut', description: 'RUT del negocio, como viene en la boleta' })
  @ApiQuery({ name: 'folio', description: 'El número de la boleta' })
  @ApiQuery({ name: 'fecha', description: 'Día de la compra, AAAA-MM-DD' })
  @ApiQuery({ name: 'total', description: 'El total exacto, en pesos' })
  async buscar(
    @Query('rut') rut: string,
    @Query('folio') folio: string,
    @Query('fecha') fecha: string,
    @Query('total') total: string,
  ): Promise<{ id: string }> {
    const id = await this.boletas.buscarPorElPapel({
      rut: rut ?? '',
      folio: Number(folio),
      fecha: fecha ?? '',
      // El total se escribe como se lee en el papel: "$12.990" o "12990".
      total: Number(String(total ?? '').replace(/[^0-9]/g, '') || NaN),
    });
    if (id === null) {
      throw new NotFoundException(
        'No encontramos una boleta con esos datos. Revisa el RUT, el número, el día y el total tal como vienen en tu boleta.',
      );
    }
    return { id };
  }

  @Public()
  // Con tope por IP: el uuid no se adivina, pero cada intento es una consulta
  // a la base, y sin tope se pueden pedir de a miles.
  @TopePorIp(CONSULTAS_PUBLICAS_POR_MINUTO)
  @Get(':id')
  @ApiOperation({ summary: 'Consulta pública de un documento tributario por su identificador' })
  async porId(@Param('id') id: string): Promise<BoletaPublica> {
    const boleta = await this.boletas.porId(id);
    if (boleta === null) {
      throw new NotFoundException('No encontramos un documento con ese identificador');
    }
    return boleta;
  }
}
