import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { UsuarioContext } from '@shared/infrastructure/usuario-context';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { IniciarCobroPosUseCase } from '../../application/cobros/iniciar-cobro-pos.use-case';
import { SincronizarIntentoUseCase } from '../../application/cobros/sincronizar-intento.use-case';
import { CancelarCobroPosUseCase } from '../../application/cobros/cancelar-cobro-pos.use-case';
import { ListarCobrosAbiertosUseCase } from '../../application/cobros/listar-cobros-abiertos.use-case';
import { ListarCobrosSinVentaUseCase } from '../../application/cobros/listar-cobros-sin-venta.use-case';
import { CobrosAbiertosQueryDto, IniciarCobroPosDto } from './dto/iniciar-cobro-pos.dto';
import { ID_DE_COBRO } from './id-de-cobro.pipe';
import { ConstanciaDelAgenteDto } from './dto/por-el-agente.dto';
import { RecibirConstanciaDelAgenteUseCase } from '../../application/cobros/recibir-constancia-del-agente.use-case';
import { PermitidoParaVender } from '@shared/infrastructure/nest/permitido-para-vender.decorator';

/**
 * El cobro con máquina desde la caja (§13.3): mandar, preguntar cómo va,
 * revisar cuando la persona miró la máquina, cancelar, y retomar al recargar.
 * Lo usa quien vende o quien maneja la caja.
 */
@ApiTags('pagos')
@RequiereModulo('ventas', 'tesoreria')
// Es vender: sigue andando con el plan en pausa (02-11-2026).
@PermitidoParaVender()
@Controller('pagos-pos/cobros')
export class PagosPosController {
  constructor(
    private readonly iniciar: IniciarCobroPosUseCase,
    private readonly sincronizar: SincronizarIntentoUseCase,
    private readonly cancelar: CancelarCobroPosUseCase,
    private readonly abiertos: ListarCobrosAbiertosUseCase,
    private readonly sinVenta: ListarCobrosSinVentaUseCase,
    private readonly recibirConstancia: RecibirConstanciaDelAgenteUseCase,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Manda a la máquina el total de una venta en borrador y devuelve el cobro' })
  iniciarCobro(@Body() dto: IniciarCobroPosDto) {
    return this.iniciar.execute({
      id: dto.id,
      ventaId: dto.ventaId,
      terminalId: dto.terminalId,
      medioPago: dto.medioPago,
      sucursalId: SucursalContext.paraEscribir('cobrar con la máquina'),
      usuarioId: UsuarioContext.actual(),
    });
  }

  // Las rutas fijas van ANTES de `:id`: si no, "abiertos" se leería como un id.
  @Get('abiertos')
  @ApiOperation({ summary: 'Los cobros vivos de una máquina, para retomarlos al recargar' })
  cobrosAbiertos(@Query() query: CobrosAbiertosQueryDto) {
    return this.abiertos.execute({ terminalId: query.terminalId });
  }

  @Get('sin-venta')
  @ApiOperation({ summary: 'La bandeja: cobros aprobados cuya venta no quedó hecha' })
  cobrosSinVenta() {
    return this.sinVenta.execute();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Cómo va el cobro; si sigue vivo, se le pregunta al proveedor (con respeto de su límite)' })
  consultarCobro(@Param('id', ID_DE_COBRO) id: string) {
    return this.sincronizar.porId({ intentoId: id });
  }

  @Post(':id/revisar')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'La persona miró la máquina: se le vuelve a preguntar al proveedor y se responde lo real' })
  revisarCobro(@Param('id', ID_DE_COBRO) id: string) {
    return this.sincronizar.porId({ intentoId: id, forzar: true });
  }

  /**
   * Cómo terminó un cobro con Getnet o Transbank, firmado por el agente del
   * local (29-10-2026). La pantalla lo trae tal cual se lo dio el agente.
   */
  @Post(':id/constancia')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Recibe la constancia firmada por el agente del local de un cobro con Getnet o Transbank',
  })
  constanciaDelAgente(@Param('id', ID_DE_COBRO) id: string, @Body() dto: ConstanciaDelAgenteDto) {
    return this.recibirConstancia.execute({
      intentoId: id,
      firmado: dto.firmado,
      firma: dto.firma,
    });
  }

  @Patch(':id/cancelar')
  @ApiOperation({ summary: 'Cancela si el cobro no llegó a la máquina; si llegó, responde 409 CANCELAR_EN_LA_MAQUINA' })
  cancelarCobro(@Param('id', ID_DE_COBRO) id: string) {
    return this.cancelar.execute({ intentoId: id });
  }
}
