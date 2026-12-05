import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { DteRecibidoRepository } from '../../domain/repositories/dte-recibido.repository';
import { DteRecibido } from '../../domain/entities/dte-recibido.entity';
import { DecidirDteRecibidoService } from '../intercambio/decidir-dte-recibido.service';
import { ReclamarDteRecibidoDto } from './dto/reclamar-dte-recibido.dto';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import { Auditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { texto } from '@modules/identidad/infrastructure/nest/auditoria/textos';

/** Días corridos que tiene el receptor para reclamar (Ley 19.983); después se da por aceptada. */
const DIAS_PARA_RECLAMAR = 8;

/** Una factura que llegó por la casilla de intercambio, como la ve la pantalla. */
function vista(recibido: DteRecibido) {
  return {
    id: recibido.id.toString(),
    tipoDte: recibido.tipoDte,
    folio: recibido.folio,
    rutEmisor: recibido.rutEmisor,
    razonSocialEmisor: recibido.razonSocialEmisor,
    montoTotal: recibido.montoTotal,
    fechaEmision: recibido.fechaEmision,
    recibidoEn: recibido.recibidoEn,
    estadoRecepcion: recibido.estadoRecepcion,
    decision: recibido.decisionComercial ?? (recibido.estadoRecepcion === 0 ? 'pendiente' : 'no_aplica'),
    motivo: recibido.motivoDecision,
    decididoEn: recibido.decididoEn,
    plazoParaReclamar: new Date(recibido.recibidoEn.getTime() + DIAS_PARA_RECLAMAR * 24 * 60 * 60_000),
  };
}

/**
 * LAS FACTURAS QUE LE LLEGAN AL NEGOCIO (F5.6 del ciclo fiscal, F4 del 12-11).
 *
 * El intercambio ya no acepta solo: acusa recibo y deja la aceptación o el
 * reclamo comercial pendiente. Acá el administrador los ve y decide. Todo es
 * solo de administradores: lo que se firma acá compromete al negocio con su
 * proveedor, y queda en la bitácora.
 */
@ApiTags('fiscal-intercambio')
@RequiereModulo('fiscal')
@UseGuards(AdminGuard)
@Controller('fiscal/intercambio')
export class FiscalIntercambioController {
  constructor(
    private readonly recibidos: DteRecibidoRepository,
    private readonly decidir: DecidirDteRecibidoService,
  ) {}

  /** `?pendientes=true` deja solo lo que espera una decisión. De lo más nuevo a lo más viejo, hasta 200. */
  @Get('recibidos')
  @ApiOperation({ summary: 'Lista las facturas que llegaron por la casilla de intercambio (solo administrador)' })
  async listar(@Query('pendientes') pendientes?: string) {
    const todos = (await this.recibidos.listar(200)).map(vista);
    return pendientes === 'true' ? todos.filter((r) => r.decision === 'pendiente') : todos;
  }

  @Post(':id/aceptar')
  @Auditar({
    que: 'fiscal.recibido-aceptado',
    accion: 'fiscal',
    entidad: 'documento-recibido',
    objetoId: ({ params }) => params.id,
    detalle: () => 'Aceptó una factura que le llegó por correo',
  })
  @ApiOperation({ summary: 'Acepta una factura recibida y le manda la respuesta firmada al emisor (solo administrador)' })
  async aceptar(@Param('id') id: string) {
    return vista(await this.decidir.ejecutar(id, { decision: 'aceptado' }));
  }

  @Post(':id/reclamar')
  @Auditar({
    que: 'fiscal.recibido-reclamado',
    accion: 'fiscal',
    entidad: 'documento-recibido',
    objetoId: ({ params }) => params.id,
    detalle: ({ body }) => `Reclamó una factura que le llegó por correo: ${texto(body.motivo)}`,
  })
  @ApiOperation({ summary: 'Reclama una factura recibida y le manda la respuesta firmada al emisor (solo administrador)' })
  async reclamar(@Param('id') id: string, @Body() dto: ReclamarDteRecibidoDto) {
    return vista(await this.decidir.ejecutar(id, { decision: 'reclamado', motivo: dto.motivo }));
  }
}
