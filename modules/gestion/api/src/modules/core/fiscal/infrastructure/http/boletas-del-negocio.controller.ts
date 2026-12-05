import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { Auditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { EmitirVentasSinBoletaUseCase } from '../../application/dte/emitir-ventas-sin-boleta.use-case';
import {
  EnvioEnDuda,
  EnvioSinRespuesta,
  EstadoDeLasBoletasQuery,
  ResumenDeLasBoletas,
} from '../persistence/typeorm/estado-de-las-boletas.query';
import { EmitirVentasSinBoletaDto } from './dto/emitir-ventas-sin-boleta.dto';
import { PermitidoParaVender } from '@shared/infrastructure/nest/permitido-para-vender.decorator';

/** Un número de la respuesta, leído suelto: el interceptor de la bitácora no conoce el tipo. */
function numeroDe(respuesta: unknown, campo: string): number {
  const valor = (respuesta as Record<string, unknown> | null)?.[campo];
  return typeof valor === 'number' ? valor : 0;
}

/**
 * LAS BOLETAS DEL NEGOCIO, PARA EL DUEÑO: CUÁNTAS ESTÁN TRABADAS Y EMITIR LAS
 * QUE QUEDARON SIN BOLETA.
 *
 * `/salud/fiscal` ya contaba los atascos, pero en palabras de programador
 * ("mira si el cron de envío de sobres está corriendo") y ninguna pantalla lo
 * llamaba. Esto es lo mismo dicho para el comerciante, y lo que puede hacer con
 * eso.
 *
 * Mirar cuántas hay lo puede quien ve las ventas: el cajero también tiene que
 * saber que el Resumen no está "al día" (y avisarle al dueño). Emitirlas, solo
 * un administrador, como la bandeja de detenidos del buzón: emitir una venta
 * re-ejecuta lo que pasa al vender, no es una consulta.
 */
@ApiTags('fiscal')
@RequiereModulo('fiscal')
// Es vender: sigue andando con el plan en pausa (02-11-2026).
@PermitidoParaVender()
@Controller('fiscal/boletas')
export class BoletasDelNegocioController {
  constructor(
    private readonly estados: EstadoDeLasBoletasQuery,
    private readonly emitir: EmitirVentasSinBoletaUseCase,
  ) {}

  @Get('estado')
  @RequiereModulo('ventas', 'fiscal')
  @ApiOperation({ summary: 'Cuántas boletas están trabadas y cuántas ventas quedaron sin boleta' })
  estado(): Promise<ResumenDeLasBoletas> {
    return this.estados.resumen(new Date());
  }

  /**
   * LOS ENVÍOS AL SII QUE QUEDARON SIN RESPUESTA, para revisarlos con el SII.
   * Solo un administrador: lo que sigue (decir si llegó) cambia qué folios
   * viajan, y eso es del dueño.
   */
  @Get('envios-en-duda')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Los envíos al SII que quedaron sin respuesta, con sus folios, para revisarlos' })
  enviosEnDuda(): Promise<EnvioEnDuda[]> {
    return this.estados.enviosEnDuda(new Date());
  }

  /**
   * LOS ENVÍOS QUE EL SII NO CONTESTÓ (F4.4 del 01-12): el SII los recibió y
   * después de unas 48 consultas todavía no dice si los acepta. Cada uno se
   * vuelve a consultar con `POST /fiscal/procesos/sobres/:sobreId/reconsultar`.
   * Solo un administrador, como los envíos en duda.
   */
  @Get('envios-sin-respuesta')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Los envíos que el SII recibió y no contestó, con sus folios, para volver a consultarlos' })
  enviosSinRespuesta(): Promise<EnvioSinRespuesta[]> {
    return this.estados.enviosSinRespuesta();
  }

  @Post('emitir-sin-boleta')
  @UseGuards(AdminGuard)
  @HttpCode(200)
  @ApiOperation({
    summary: 'Emite las ventas que quedaron sin boleta (las que el sistema dejó de intentar), si ya hay folios',
  })
  @Auditar({
    que: 'venta.boletas-emitidas',
    accion: 'fiscal',
    entidad: 'venta',
    objetoId: ({ body }) => (Array.isArray(body.ventaIds) && body.ventaIds.length === 1 ? String(body.ventaIds[0]) : null),
    detalle: ({ respuesta }) => {
      const emitidas = numeroDe(respuesta, 'emitidas');
      return emitidas === 1
        ? 'Emitió la boleta de una venta que había quedado sin boleta'
        : `Emitió las boletas de ${emitidas} ventas que habían quedado sin boleta`;
    },
    datos: ({ respuesta }) => ({ emitidas: numeroDe(respuesta, 'emitidas'), sinFolios: numeroDe(respuesta, 'sinFolios') }),
    si: ({ respuesta }) => numeroDe(respuesta, 'emitidas') > 0,
  })
  emitirSinBoleta(@Body() dto: EmitirVentasSinBoletaDto) {
    return this.emitir.execute(dto.ventaIds ?? null, new Date());
  }
}
