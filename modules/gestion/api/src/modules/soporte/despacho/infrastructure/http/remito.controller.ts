import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { tope } from '@shared/infrastructure/nest/topes-de-intentos';
import { ConfirmacionDeAdminPort } from '../../application/ports/confirmacion-de-admin.port';
import { ClaveParaAnularGuiaException } from '../../despacho.exceptions';
import { AnularRemitoDto } from './dto/anular-remito.dto';
import { CrearRemitoBorradorUseCase } from '../../application/crear-remito-borrador.use-case';
import { AgregarItemRemitoUseCase } from '../../application/agregar-item-remito.use-case';
import { QuitarItemRemitoUseCase } from '../../application/quitar-item-remito.use-case';
import { EmitirRemitoUseCase } from '../../application/emitir-remito.use-case';
import { MarcarRemitoFacturadoUseCase } from '../../application/marcar-remito-facturado.use-case';
import { AnularRemitoUseCase } from '../../application/anular-remito.use-case';
import { ConsultarRemitoUseCase } from '../../application/consultar-remito.use-case';
import { ListarRemitosPendientesFacturarUseCase } from '../../application/listar-remitos-pendientes-facturar.use-case';
import { ListarRemitosDelPeriodoUseCase } from '../../application/listar-remitos-del-periodo.use-case';
import { CrearRemitoBorradorDto } from './dto/crear-remito-borrador.dto';
import { AgregarItemRemitoDto } from './dto/agregar-item-remito.dto';
import { MarcarRemitoFacturadoDto } from './dto/marcar-remito-facturado.dto';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';

/** Mismo tope por IP que las otras claves de supervisor (`cobro.controller.ts`). */
const CLAVES_DE_SUPERVISOR_POR_MINUTO = tope(10);

/**
 * Endpoints de remitos (guías de despacho) del tenant activo (lo resuelve el
 * AuthContextMiddleware). El controller solo traduce HTTP ↔ caso de uso.
 */
@ApiTags('despacho')
@RequiereModulo('remitos')
@Controller('remitos')
export class RemitoController {
  constructor(
    private readonly crearBorrador: CrearRemitoBorradorUseCase,
    private readonly agregarItem: AgregarItemRemitoUseCase,
    private readonly quitarItem: QuitarItemRemitoUseCase,
    private readonly emitir: EmitirRemitoUseCase,
    private readonly marcarFacturado: MarcarRemitoFacturadoUseCase,
    private readonly anular: AnularRemitoUseCase,
    private readonly consultar: ConsultarRemitoUseCase,
    private readonly listarPendientes: ListarRemitosPendientesFacturarUseCase,
    private readonly listarDelPeriodo: ListarRemitosDelPeriodoUseCase,
    private readonly identidad: ConfirmacionDeAdminPort,
  ) {}

  /** Todas las guías emitidas del período, con su estado: por facturar, facturadas y anuladas. */
  @Get()
  @ApiOperation({ summary: 'Lista las guías de despacho emitidas en el período, con su estado' })
  @ApiQuery({ name: 'desde', description: 'ISO 8601' })
  @ApiQuery({ name: 'hasta', description: 'ISO 8601' })
  listarRemitosDelPeriodo(@Query('desde') desdeIso: string, @Query('hasta') hastaIso: string) {
    return this.listarDelPeriodo.execute({ desde: new Date(desdeIso), hasta: new Date(hastaIso) });
  }

  @Get('pendientes-facturar')
  @ApiOperation({ summary: 'Lista los remitos emitidos aún sin factura asociada' })
  listarPendientesFacturar() {
    return this.listarPendientes.execute();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Consulta un remito por su id' })
  async consultarRemito(@Param('id') id: string) {
    const remito = await this.consultar.execute({ id });
    if (remito == null) {
      throw new NotFoundException(`No se encontró el remito ${id}`);
    }
    return remito;
  }

  @Post()
  @ApiOperation({ summary: 'Abre un remito en borrador para el despacho de mercadería' })
  crearRemitoBorrador(@Body() dto: CrearRemitoBorradorDto) {
    return this.crearBorrador.execute({ ...dto });
  }

  @Post(':id/items')
  @HttpCode(204)
  @ApiOperation({ summary: 'Agrega un ítem al remito en borrador' })
  agregarItemRemito(@Param('id') id: string, @Body() dto: AgregarItemRemitoDto) {
    return this.agregarItem.execute({ remitoId: id, item: dto.item });
  }

  @Delete(':id/items/:itemId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Quita un ítem del remito en borrador' })
  quitarItemRemito(@Param('id') id: string, @Param('itemId') itemId: string) {
    return this.quitarItem.execute({ remitoId: id, itemId });
  }

  @Post(':id/emitir')
  @ApiOperation({ summary: 'Emite el remito: le asigna correlativo y lo congela' })
  emitirRemito(@Param('id') id: string) {
    return this.emitir.execute({ remitoId: id });
  }

  @Post(':id/facturar')
  @HttpCode(204)
  @ApiOperation({ summary: 'Enlaza un remito emitido con la venta que lo factura' })
  marcarRemitoFacturado(@Param('id') id: string, @Body() dto: MarcarRemitoFacturadoDto) {
    return this.marcarFacturado.execute({ remitoId: id, ventaId: dto.ventaId });
  }

  /**
   * ANULAR UNA GUÍA YA DESPACHADA PIDE LA CLAVE DE UN ADMINISTRADOR (revisión
   * del 28-11-2026, #58), igual que anular un cobro o una compra. Anular
   * devuelve al stock todo lo que salió en el camión: con solo el permiso de
   * guías, cualquiera hacía aparecer mercadería que ya no está. La clave va
   * tipeada de nuevo, con el mismo tope por IP que las otras, y la anulación
   * queda en la bitácora por su evento (`remito.anulado`). Lo que vuelve
   * rechazado al cerrar una ruta no pasa por acá: lo anula el reparto, que ya
   * rindió el camión.
   */
  @Post(':id/anular')
  @HttpCode(204)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: CLAVES_DE_SUPERVISOR_POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({ summary: 'Anula un remito emitido (repone el stock despachado). Pide la clave de un admin' })
  async anularRemito(@Param('id') id: string, @Body() dto: AnularRemitoDto) {
    if (!dto?.clave || !(await this.identidad.confirmar(dto.clave))) {
      throw new ClaveParaAnularGuiaException();
    }
    return this.anular.execute({ remitoId: id });
  }
}
