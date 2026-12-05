import { Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CrearNotaDebitoBorradorUseCase } from '../../application/nota-debito/crear-nota-debito-borrador.use-case';
import { AgregarLineaNotaDebitoUseCase } from '../../application/nota-debito/agregar-linea-nota-debito.use-case';
import { ActualizarLineaNotaDebitoUseCase } from '../../application/nota-debito/actualizar-linea-nota-debito.use-case';
import { QuitarLineaNotaDebitoUseCase } from '../../application/nota-debito/quitar-linea-nota-debito.use-case';
import { EmitirNotaDebitoUseCase } from '../../application/nota-debito/emitir-nota-debito.use-case';
import { AnularNotaDebitoUseCase } from '../../application/nota-debito/anular-nota-debito.use-case';
import { ClonarNotaDebitoUseCase } from '../../application/nota-debito/clonar-nota-debito.use-case';
import { ConsultarNotaDebitoUseCase } from '../../application/nota-debito/consultar-nota-debito.use-case';
import { ListarNotasDebitoUseCase } from '../../application/nota-debito/listar-notas-debito.use-case';
import { CrearNotaDebitoDto } from './dto/crear-nota-debito.dto';
import { AgregarLineaDto } from './dto/agregar-linea.dto';
import { ActualizarLineaDto } from './dto/actualizar-linea.dto';
import { codRefDesdeApi } from './dto/codigo-referencia-sii.mapper';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { NotaDebitoDTO } from '../../application/nota-debito/nota-debito.mapper';
import { LocalDeDocumentosQuery } from '../persistence/typeorm/local-de-documentos.query';
import { PermitidoParaVender } from '@shared/infrastructure/nest/permitido-para-vender.decorator';

/**
 * Endpoints de notas de débito del tenant activo (lo resuelve el
 * AuthContextMiddleware). El controller solo traduce HTTP ↔ caso de uso: abre el
 * borrador contra una venta emitida/congelada, edita sus líneas, lo emite (sin
 * tope, RN-13), lo anula, lo clona si fue rechazado y lo consulta/lista.
 * Congelar/rechazar NO tienen ruta: reaccionan al veredicto fiscal por el bus
 * de eventos (DteVeredictoHandler).
 */
@ApiTags('ventas')
// Las notas de débito son del mismo módulo que las de crédito desde el
// 24-10-2026: "Notas de crédito y débito".
@RequiereModulo('notas_credito')
// Es vender: sigue andando con el plan en pausa (02-11-2026).
@PermitidoParaVender()
@Controller('notas-debito')
export class NotaDebitoController {
  constructor(
    private readonly crear: CrearNotaDebitoBorradorUseCase,
    private readonly agregarItem: AgregarLineaNotaDebitoUseCase,
    private readonly actualizarItem: ActualizarLineaNotaDebitoUseCase,
    private readonly quitarItem: QuitarLineaNotaDebitoUseCase,
    private readonly emitir: EmitirNotaDebitoUseCase,
    private readonly anular: AnularNotaDebitoUseCase,
    private readonly clonar: ClonarNotaDebitoUseCase,
    private readonly consultar: ConsultarNotaDebitoUseCase,
    private readonly listar: ListarNotasDebitoUseCase,
    private readonly locales: LocalDeDocumentosQuery,
  ) {}

  /**
   * Le pega a cada nota el local donde se hizo, como en las de crédito: desde
   * "Todos los locales" la pantalla dice de qué local es cada una, y emite el
   * borrador parado en ese local (el servidor no la emite desde otro).
   */
  private async conSuLocal(notas: NotaDebitoDTO[]): Promise<Array<NotaDebitoDTO & { sucursalId: string | null }>> {
    const locales = await this.locales.deNotasDeDebito(notas.map((n) => n.id));
    return notas.map((n) => ({ ...n, sucursalId: locales.get(n.id) ?? null }));
  }

  @Post()
  @ApiOperation({ summary: 'Abre una nota de débito en borrador contra una venta emitida/congelada' })
  crearBorrador(@Body() dto: CrearNotaDebitoDto) {
    return this.crear.execute({
      comprobanteId: dto.comprobanteId,
      motivo: dto.motivo,
      fecha: dto.fecha,
      codRef: codRefDesdeApi(dto.CodigoReferenciaSii),
      lineas: dto.lineas,
    });
  }

  @Post(':id/lineas')
  @ApiOperation({ summary: 'Agrega una línea al borrador de la nota de débito' })
  agregar(@Param('id') id: string, @Body() dto: AgregarLineaDto) {
    return this.agregarItem.execute({
      documentoId: id,
      linea: { ...dto.linea, productoId: dto.linea.productoId ?? undefined },
    });
  }

  @Patch(':id/lineas/:lineaId')
  @ApiOperation({ summary: 'Actualiza una línea del borrador de la nota de débito' })
  actualizar(@Param('id') id: string, @Param('lineaId') lineaId: string, @Body() dto: ActualizarLineaDto) {
    return this.actualizarItem.execute({
      documentoId: id,
      lineaId,
      cambios: dto,
    });
  }

  @Delete(':id/lineas/:lineaId')
  @ApiOperation({ summary: 'Quita una línea del borrador de la nota de débito' })
  quitar(@Param('id') id: string, @Param('lineaId') lineaId: string) {
    return this.quitarItem.execute({
      documentoId: id,
      lineaId,
    });
  }

  @Post(':id/emitir')
  @ApiOperation({ summary: 'Emite la nota de débito (sin tope contra la venta, RN-13)' })
  emitirNota(@Param('id') id: string) {
    return this.emitir.execute({ documentoId: id });
  }

  @Post(':id/anular')
  @ApiOperation({ summary: 'Anula una nota de débito en borrador o rechazada y publica nota-debito.anulada' })
  anularNota(@Param('id') id: string) {
    return this.anular.execute({ documentoId: id });
  }

  @Post(':id/clonar')
  @ApiOperation({ summary: 'Clona una nota de débito rechazada a un borrador nuevo' })
  clonarNota(@Param('id') id: string) {
    return this.clonar.execute({ documentoId: id });
  }

  @Get()
  @ApiOperation({ summary: 'Lista las notas de débito con su local, opcionalmente filtradas por venta (?ventaId=)' })
  async listarNotas(@Query('ventaId') ventaId?: string) {
    return this.conSuLocal(await this.listar.execute({ comprobanteId: ventaId }));
  }

  @Get(':id')
  @ApiOperation({ summary: 'Consulta una nota de débito con sus totales derivados' })
  async consultarNota(@Param('id') id: string) {
    const nota = await this.consultar.execute(id);
    if (nota == null) {
      throw new NotFoundException(`Nota de débito ${id} no encontrada`);
    }
    const [conLocal] = await this.conSuLocal([nota]);
    return conLocal;
  }
}
