import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ConsultarPreparacionFiscalUseCase } from '../../application/preparacion/consultar-preparacion-fiscal.use-case';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';

/**
 * Qué le falta al negocio para emitir. Solo lectura.
 *
 * Pide la clave de las pantallas que la llaman, y nada más: Configuración
 * (`config`: la pestaña SII y el interruptor de módulos, antes de encender la
 * emisión), el Resumen (`dashboard`: los primeros pasos y el "Facturación al día
 * con el SII", que se dice solo si esto contesta que está listo) y Vender
 * (`ventas`: antes de cobrar mira si quedan folios del documento elegido, para
 * no emitir una boleta sin folio). No hay pantalla que se abra con `fiscal`, así
 * que esa clave no entra. No trae nada sensible: sí o no, y cuántos folios.
 */
@ApiTags('fiscal')
@RequiereModulo('config', 'dashboard', 'ventas')
@Controller('fiscal')
export class PreparacionFiscalController {
  constructor(private readonly consultar: ConsultarPreparacionFiscalUseCase) {}

  @Get('preparacion')
  @ApiOperation({ summary: 'Qué le falta al negocio para emitir: datos del emisor, certificado y folios' })
  preparacion() {
    return this.consultar.execute(new Date());
  }
}
