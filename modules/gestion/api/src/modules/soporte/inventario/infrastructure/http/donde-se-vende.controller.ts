import { Body, Controller, Get, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { Auditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { campo, texto } from '@modules/identidad/infrastructure/nest/auditoria/textos';
import { CambiarDondeSeVendeUseCase } from '../../application/cambiar-donde-se-vende.use-case';
import { DondeSeVendePort } from '../../application/ports/donde-se-vende.port';
import { CambiarDondeSeVendeDto } from './dto/donde-se-vende.dto';

/**
 * EN QUÉ LOCALES SE VENDE CADA PRODUCTO (24-10-2026).
 *
 * Un controller aparte y no rutas nuevas en el del catálogo o en el de stock:
 * es la marca de la ficha de stock de cada local, y así lo que ya existía no se
 * toca.
 */
@ApiTags('inventario')
@Controller('inventario/donde-se-vende')
export class DondeSeVendeController {
  constructor(
    private readonly cambiar: CambiarDondeSeVendeUseCase,
    private readonly dondeSeVende: DondeSeVendePort,
  ) {}

  /**
   * Los productos apagados en el local donde está la sesión, para sacarlos del
   * mostrador y del conteo. Vacío en "Todos los locales". Lo lee el cajero, así
   * que lo abren los módulos de vender además del de stock.
   *
   * Va antes de `:productoId` por el orden de resolución de Nest.
   */
  @Get('apagados-aqui')
  @RequiereModulo('ventas', 'inventario', 'pedidos', 'produccion')
  @ApiOperation({ summary: 'Los productos que no se venden en el local de la sesión' })
  async apagadosAqui(): Promise<{ productoIds: string[] }> {
    const local = SucursalContext.filtro();
    if (local === null) return { productoIds: [] };
    return { productoIds: [...(await this.dondeSeVende.apagadosEn(local))] };
  }

  @Get(':productoId')
  @RequiereModulo('inventario', 'config')
  @ApiOperation({ summary: 'Los locales abiertos y si el producto se vende en cada uno' })
  locales(@Param('productoId', ParseUUIDPipe) productoId: string) {
    return this.dondeSeVende.locales(productoId);
  }

  @Put(':productoId')
  @RequiereModulo('inventario', 'config')
  @Auditar({
    que: 'producto.locales',
    accion: 'editar',
    entidad: 'producto',
    objetoId: ({ params }) => params.productoId,
    detalle: ({ body, respuesta }) =>
      `${body.seVende === true ? 'Volvió a vender' : 'Dejó de vender'} el producto en ${
        texto(campo(respuesta, 'local')) || 'un local'
      }`,
    datos: ({ body }) => ({ sucursalId: texto(body.sucursalId), seVende: body.seVende === true }),
  })
  @ApiOperation({ summary: 'Prende o apaga el producto en un local (su stock ahí se conserva)' })
  cambiarDondeSeVende(@Param('productoId', ParseUUIDPipe) productoId: string, @Body() dto: CambiarDondeSeVendeDto) {
    return this.cambiar.execute({ productoId, sucursalId: dto.sucursalId, seVende: dto.seVende });
  }
}
