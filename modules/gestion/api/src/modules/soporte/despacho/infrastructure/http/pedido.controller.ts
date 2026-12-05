import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import {
  AnularPedidoUseCase,
  ConsultarPedidoUseCase,
  DespacharPedidoUseCase,
  EntregarPedidoUseCase,
  ListarPedidosPendientesUseCase,
  ListarRepartidoresUseCase,
  PrepararPedidoUseCase,
  TomarPedidoUseCase,
} from '../../application/pedido.use-cases';
import {
  DespacharPedidoDto,
  EntregarPedidoDto,
  TomarPedidoDto,
} from './dto/tomar-pedido.dto';

/**
 * Los pedidos que la distribuidora toma hoy para entregar después.
 *
 * Pide el módulo `pedidos`, que es el de SU pantalla. Pedía `remitos`, el de
 * Despacho: eran dos módulos distintos del catálogo, se venden por separado, y
 * quien tenía las guías se llevaba los pedidos de yapa aunque el admin no se
 * los hubiera dado.
 *
 * La lista de pendientes es la excepción: Rutas de reparto también la muestra
 * para armar la hoja de ruta, así que ahí entran las dos claves.
 */
@ApiTags('despacho')
@RequiereModulo('pedidos')
@Controller('pedidos')
export class PedidoController {
  constructor(
    private readonly tomar: TomarPedidoUseCase,
    private readonly listarPendientes: ListarPedidosPendientesUseCase,
    private readonly consultar: ConsultarPedidoUseCase,
    private readonly preparar: PrepararPedidoUseCase,
    private readonly despachar: DespacharPedidoUseCase,
    private readonly entregar: EntregarPedidoUseCase,
    private readonly anular: AnularPedidoUseCase,
    private readonly listarRepartidores: ListarRepartidoresUseCase,
  ) {}

  /** También la lee Rutas de reparto, para elegir qué se sube al camión. */
  @Get()
  @RequiereModulo('pedidos')
  @ApiOperation({ summary: 'Los pedidos por entregar, del día más cercano al más lejano' })
  listar() {
    return this.listarPendientes.execute();
  }

  /**
   * A QUIÉN SE LE PUEDE DAR EL PEDIDO.
   *
   * Va ANTES de `@Get(':id')` a propósito: Nest resuelve por orden y
   * `/pedidos/repartidores` entraría por la ruta con parámetro, buscando un
   * pedido llamado "repartidores".
   *
   * Solo el id y el nombre: la lista completa de usuarios sigue siendo del
   * dueño. Antes la pantalla pedía `GET /usuarios`, cerrado con AdminGuard, y
   * al que atiende el mostrador le llegaba vacía.
   */
  @Get('repartidores')
  @RequiereModulo('pedidos')
  @ApiOperation({ summary: 'La gente activa del negocio que puede llevar un pedido (id y nombre)' })
  repartidores() {
    return this.listarRepartidores.execute();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Un pedido con todo lo que pidió el cliente' })
  consultarPedido(@Param('id') id: string) {
    return this.consultar.execute(id);
  }

  @Post()
  @ApiOperation({ summary: 'Toma un pedido con todo lo que pidió el cliente' })
  tomarPedido(@Body() dto: TomarPedidoDto) {
    return this.tomar.execute({ ...dto, notas: dto.notas ?? null });
  }

  @Patch(':id/preparar')
  @ApiOperation({ summary: 'Marca que ya está armado y listo para subir al camión' })
  prepararPedido(@Param('id') id: string) {
    return this.preparar.execute(id);
  }

  /**
   * SALIÓ CON ALGUIEN.
   *
   * Es el estado que le faltaba al reparto de barrio: el pedido ya no está en
   * el mostrador pero la plata todavía no volvió.
   */
  @Patch(':id/despachar')
  @ApiOperation({ summary: 'Marca que salió a reparto y con quién' })
  despacharPedido(@Param('id') id: string, @Body() dto: DespacharPedidoDto) {
    return this.despachar.execute({ id, repartidorId: dto.repartidorId });
  }

  @Patch(':id/entregar')
  @ApiOperation({ summary: 'Marca la entrega (con la venta o guía que la respalda, o sin papel si la retiró el cliente)' })
  entregarPedido(@Param('id') id: string, @Body() dto: EntregarPedidoDto) {
    return this.entregar.execute({ id, documentoId: dto.documentoId ?? null });
  }

  @Patch(':id/anular')
  @ApiOperation({ summary: 'Anula un pedido que no se va a entregar' })
  anularPedido(@Param('id') id: string) {
    return this.anular.execute(id);
  }
}
