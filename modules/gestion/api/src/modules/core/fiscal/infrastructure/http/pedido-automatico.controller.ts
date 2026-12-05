import { Body, Controller, Get, Param, Put, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import { ConfigurarPedidoAutomaticoUseCase } from '../../application/caf/configurar-pedido-automatico.use-case';
import { VerPedidosAutomaticosUseCase } from '../../application/caf/ver-pedidos-automaticos.use-case';
import { ConfigurarPedidoAutomaticoDto } from './dto/configurar-pedido-automatico.dto';

/**
 * EL PEDIDO AUTOMÁTICO DE FOLIOS, en Configuración, pestaña SII.
 *
 * Mirar es de cualquiera con Configuración o Fiscal, igual que los folios.
 * Cambiarlo es de un administrador: encenderlo deja al sistema haciendo
 * trámites ante el SII a nombre del negocio, y lo que el SII entrega no se
 * devuelve.
 */
@ApiTags('fiscal')
@RequiereModulo('config', 'fiscal')
@Controller('fiscal/folios/pedido-automatico')
export class PedidoAutomaticoController {
  constructor(
    private readonly ver: VerPedidosAutomaticosUseCase,
    private readonly configurar: ConfigurarPedidoAutomaticoUseCase,
  ) {}

  @Get()
  @ApiOperation({ summary: 'El pedido automático de cada tipo de documento, con lo que queda y lo usado en el mes' })
  async listar() {
    return this.ver.execute(new Date());
  }

  /**
   * Guarda lo que elige el dueño para un tipo y devuelve esa misma entrada.
   * Guardar destraba un pedido detenido por tres fallos seguidos.
   */
  @Put(':tipoDte')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Activa, apaga o cambia el pedido automático de un tipo de documento' })
  async guardar(@Param('tipoDte') tipoDte: string, @Body() body: ConfigurarPedidoAutomaticoDto) {
    const ahora = new Date();
    // `TipoDte.desdeCodigo` rechaza lo que no es del catálogo, incluido lo que
    // no es un número, con `TIPO_DTE_INVALIDO`.
    await this.configurar.execute(
      { tipoDte: Number(tipoDte), activo: body.activo, cantidad: body.cantidad, cadaDias: body.cadaDias },
      ahora,
    );
    return this.ver.deUnTipo(Number(tipoDte), ahora);
  }
}
