import { Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CrearNotaCreditoBorradorUseCase } from '../../application/nota-credito/crear-nota-credito-borrador.use-case';
import { AgregarLineaNotaCreditoUseCase } from '../../application/nota-credito/agregar-linea-nota-credito.use-case';
import { ActualizarLineaNotaCreditoUseCase } from '../../application/nota-credito/actualizar-linea-nota-credito.use-case';
import { QuitarLineaNotaCreditoUseCase } from '../../application/nota-credito/quitar-linea-nota-credito.use-case';
import { EmitirNotaCreditoUseCase } from '../../application/nota-credito/emitir-nota-credito.use-case';
import { AnularNotaCreditoUseCase } from '../../application/nota-credito/anular-nota-credito.use-case';
import { ClonarNotaCreditoUseCase } from '../../application/nota-credito/clonar-nota-credito.use-case';
import { ConsultarNotaCreditoUseCase } from '../../application/nota-credito/consultar-nota-credito.use-case';
import { ListarNotasCreditoUseCase } from '../../application/nota-credito/listar-notas-credito.use-case';
import { CrearNotaCreditoDto, EmitirNotaCreditoDto } from './dto/crear-nota-credito.dto';
import { AgregarLineaDto } from './dto/agregar-linea.dto';
import { ActualizarLineaDto } from './dto/actualizar-linea.dto';
import { codRefDesdeApi } from './dto/codigo-referencia-sii.mapper';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { NotaCreditoDTO } from '../../application/nota-credito/nota-credito.mapper';
import { LocalDeDocumentosQuery } from '../persistence/typeorm/local-de-documentos.query';
import { PermitidoParaVender } from '@shared/infrastructure/nest/permitido-para-vender.decorator';
import { FoliosDeNotaDeCreditoPort } from '../../application/ports/folios-de-nota-de-credito.port';

/**
 * Endpoints de notas de crédito del tenant activo (lo resuelve el
 * AuthContextMiddleware). El controller solo traduce HTTP ↔ caso de uso: abre el
 * borrador contra una venta emitida/congelada, edita sus líneas, lo emite (el
 * dominio valida el tope RN-12), lo anula, lo clona si fue rechazado y lo
 * consulta/lista. Congelar/rechazar NO tienen ruta: reaccionan al veredicto
 * fiscal por el bus de eventos (DteVeredictoHandler).
 */
@ApiTags('ventas')
@RequiereModulo('notas_credito')
// Es vender: sigue andando con el plan en pausa (02-11-2026).
@PermitidoParaVender()
@Controller('notas-credito')
export class NotaCreditoController {
  constructor(
    private readonly crear: CrearNotaCreditoBorradorUseCase,
    private readonly agregarItem: AgregarLineaNotaCreditoUseCase,
    private readonly actualizarItem: ActualizarLineaNotaCreditoUseCase,
    private readonly quitarItem: QuitarLineaNotaCreditoUseCase,
    private readonly emitir: EmitirNotaCreditoUseCase,
    private readonly anular: AnularNotaCreditoUseCase,
    private readonly clonar: ClonarNotaCreditoUseCase,
    private readonly consultar: ConsultarNotaCreditoUseCase,
    private readonly listar: ListarNotasCreditoUseCase,
    private readonly locales: LocalDeDocumentosQuery,
    private readonly folios: FoliosDeNotaDeCreditoPort,
  ) {}

  /**
   * Le pega a cada nota el local donde se hizo la devolución. Es para la
   * columna "Local" de la pantalla en "Todos los locales".
   */
  private async conSuLocal(notas: NotaCreditoDTO[]): Promise<Array<NotaCreditoDTO & { sucursalId: string | null }>> {
    const locales = await this.locales.deNotasDeCredito(notas.map((n) => n.id));
    return notas.map((n) => ({ ...n, sucursalId: locales.get(n.id) ?? null }));
  }

  @Post()
  @ApiOperation({ summary: 'Abre una nota de crédito en borrador contra una venta emitida/congelada' })
  crearBorrador(@Body() dto: CrearNotaCreditoDto) {
    return this.crear.execute({
      comprobanteId: dto.comprobanteId,
      motivo: dto.motivo,
      fecha: dto.fecha,
      codRef: codRefDesdeApi(dto.CodigoReferenciaSii),
      formaDevolucion: dto.formaDevolucion,
      lineas: dto.lineas,
    });
  }

  @Post(':id/lineas')
  @ApiOperation({ summary: 'Agrega una línea al borrador de la nota de crédito' })
  agregar(@Param('id') id: string, @Body() dto: AgregarLineaDto) {
    return this.agregarItem.execute({
      documentoId: id,
      linea: { ...dto.linea, productoId: dto.linea.productoId ?? undefined },
    });
  }

  @Patch(':id/lineas/:lineaId')
  @ApiOperation({ summary: 'Actualiza una línea del borrador de la nota de crédito' })
  actualizar(@Param('id') id: string, @Param('lineaId') lineaId: string, @Body() dto: ActualizarLineaDto) {
    return this.actualizarItem.execute({
      documentoId: id,
      lineaId,
      cambios: dto,
    });
  }

  @Delete(':id/lineas/:lineaId')
  @ApiOperation({ summary: 'Quita una línea del borrador de la nota de crédito' })
  quitar(@Param('id') id: string, @Param('lineaId') lineaId: string) {
    return this.quitarItem.execute({
      documentoId: id,
      lineaId,
    });
  }

  @Post(':id/emitir')
  @ApiOperation({ summary: 'Emite la nota de crédito (valida el tope contra la venta, RN-12)' })
  emitirNota(@Param('id') id: string, @Body() dto: EmitirNotaCreditoDto = {}) {
    // `vuelveAlEstante` en false: lo devuelto vino roto o vencido y va a merma.
    return this.emitir.execute({ documentoId: id, vuelveAlEstante: dto.vuelveAlEstante });
  }

  @Post(':id/anular')
  @ApiOperation({ summary: 'Anula una nota de crédito en borrador o rechazada y publica nota-credito.anulada' })
  anularNota(@Param('id') id: string) {
    return this.anular.execute({ documentoId: id });
  }

  @Post(':id/clonar')
  @ApiOperation({ summary: 'Clona una nota de crédito rechazada a un borrador nuevo' })
  clonarNota(@Param('id') id: string) {
    return this.clonar.execute({ documentoId: id });
  }

  /**
   * Para que la pantalla avise ANTES de devolver el dinero que no hay folios de
   * nota de crédito. `true` también si el negocio no emite al SII. Va antes de
   * `:id` para que esa ruta no se la quede.
   */
  @Get('folios')
  @ApiOperation({ summary: 'Dice si hay folios de nota de crédito para emitirla ante el SII' })
  async hayFolios(): Promise<{ hayFolios: boolean }> {
    return { hayFolios: await this.folios.alcanzanParaEmitir() };
  }

  @Get()
  @ApiOperation({
    summary:
      'Lista las notas de crédito del local activo (todas en el consolidado), o todas las de una venta (?ventaId=)',
  })
  async listarNotas(@Query('ventaId') ventaId?: string) {
    return this.conSuLocal(await this.listar.execute({ comprobanteId: ventaId }));
  }

  @Get(':id')
  @ApiOperation({ summary: 'Consulta una nota de crédito con sus totales derivados' })
  async consultarNota(@Param('id') id: string) {
    const nota = await this.consultar.execute(id);
    if (nota == null) {
      throw new NotFoundException(`Nota de crédito ${id} no encontrada`);
    }
    const [conLocal] = await this.conSuLocal([nota]);
    return conLocal;
  }
}
