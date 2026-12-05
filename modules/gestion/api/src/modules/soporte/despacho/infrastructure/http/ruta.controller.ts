import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { exigirDia } from '@shared/infrastructure/nest/dia-de-la-consulta';
import {
  ArmarRutaUseCase,
  CerrarRutaUseCase,
  ListarRutasDelDiaUseCase,
  MarcarParadaUseCase,
  SacarRutaALaCalleUseCase,
} from '../../application/ruta-reparto.use-cases';
import { EnvasesEnLaCalleQuery } from '../persistence/typeorm/envases-en-la-calle.query';
import { ArmarRutaDto, CerrarRutaDto, MarcarParadaDto } from './dto/ruta.dto';

/**
 * Las hojas de ruta del reparto.
 *
 * Pide `rutas`, el módulo de SU pantalla, y no `remitos`: son dos módulos del
 * catálogo que se contratan por separado, y con el de las guías se entraba al
 * reparto, incluida la rendición de la plata que trae el camión, sin que nadie
 * lo hubiera otorgado.
 */
@ApiTags('despacho')
// Las rutas de reparto son del mismo módulo que los pedidos desde el
// 24-10-2026: "Pedidos y reparto".
@RequiereModulo('pedidos')
@Controller('rutas')
export class RutaController {
  constructor(
    private readonly armar: ArmarRutaUseCase,
    private readonly listarDelDia: ListarRutasDelDiaUseCase,
    private readonly marcarParada: MarcarParadaUseCase,
    private readonly cerrar: CerrarRutaUseCase,
    private readonly sacar: SacarRutaALaCalleUseCase,
    private readonly envases: EnvasesEnLaCalleQuery,
  ) {}

  /**
   * CUÁNTOS CAJONES HAY EN LA CALLE Y EN PODER DE QUIÉN.
   *
   * Va antes de cualquier `:id` por el orden de resolución de Nest.
   */
  @Get('envases')
  @ApiOperation({ summary: 'Los envases que están en la calle, por cliente' })
  envasesEnLaCalle() {
    return this.envases.porCliente();
  }

  /**
   * EL CAMIÓN CARGA Y SALE.
   *
   * En el circuito con guía es acá donde la mercadería deja el depósito de
   * verdad: sale una guía por pedido y el stock baja.
   */
  @Patch(':id/salir')
  @ApiOperation({ summary: 'Saca la ruta a la calle: en el circuito con guía, despacha la carga' })
  salirALaCalle(@Param('id') id: string) {
    return this.sacar.execute(id);
  }

  @Get()
  @ApiOperation({ summary: 'Las rutas de un día' })
  @ApiQuery({ name: 'fecha', description: 'AAAA-MM-DD' })
  listar(@Query('fecha') fecha: string) {
    // Sin fecha o mal escrita llegaba a la base y volvía como error interno.
    return this.listarDelDia.execute(exigirDia(fecha, 'el día de las rutas'));
  }

  @Post()
  @ApiOperation({ summary: 'Arma una ruta con los pedidos en el orden en que se entregan' })
  armarRuta(@Body() dto: ArmarRutaDto) {
    return this.armar.execute({ ...dto, repartidorId: dto.repartidorId ?? null });
  }

  @Patch(':id/paradas/:pedidoId')
  @ApiOperation({ summary: 'Marca cómo terminó una parada' })
  marcar(
    @Param('id') id: string,
    @Param('pedidoId') pedidoId: string,
    @Body() dto: MarcarParadaDto,
  ) {
    return this.marcarParada.execute({
      rutaId: id,
      pedidoId,
      estado: dto.estado,
      notas: dto.notas ?? null,
      // Lo que cobró en la puerta. NO entra a la caja acá: se queda anotado
      // hasta que el camión vuelve y rinde, porque hasta entonces esa plata
      // está en el bolsillo del repartidor.
      cobro:
        dto.cobrado !== undefined && dto.cobrado > 0
          ? { monto: dto.cobrado, medioPago: dto.medioPago ?? 'efectivo' }
          : null,
      // Los cajones que viajan. Se mandan juntos porque son una sola cuenta:
      // dejó 12 y trajo 8 es lo mismo que decir que quedaron 4 afuera.
      envases:
        dto.envasesDejados !== undefined || dto.envasesRecuperados !== undefined
          ? {
              dejados: dto.envasesDejados ?? 0,
              recuperados: dto.envasesRecuperados ?? 0,
            }
          : null,
      // Lo que el cliente no se quedó: se descuenta de lo que se le factura, y
      // en el circuito con guía vuelve al depósito al cerrar la ruta.
      devoluciones: dto.devoluciones ?? null,
    });
  }

  /**
   * VUELVE EL CAMIÓN Y RINDE.
   *
   * Devuelve la rendición: cuántas entregó, cuántas volvieron y cuánta plata
   * trae separada por medio de pago. Con `cuentaId`, esa plata entra a la caja
   * en el mismo acto.
   */
  @Patch(':id/cerrar')
  @ApiOperation({ summary: 'Cierra el día y rinde: entregas, rechazos y la plata que trae' })
  cerrarRuta(@Param('id') id: string, @Body() dto: CerrarRutaDto) {
    return this.cerrar.execute({
      id,
      cuentaId: dto.cuentaId ?? null,
      devolucionAMerma: dto.devolucionAMerma ?? false,
    });
  }
}
