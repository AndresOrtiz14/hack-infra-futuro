import { BadRequestException, Body, Controller, Delete, Get, Param, Post, Put, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import { PASOS_MARCABLES, PasoMarcable } from '../../domain/entities/certificacion-de-boleta.entity';
import { ConsultarCertificacionUseCase } from '../../application/certificacion/consultar-certificacion.use-case';
import {
  DesmarcarPasoDeCertificacionUseCase,
  MarcarPasoDeCertificacionUseCase,
  ResponderSistemaGratuitoUseCase,
} from '../../application/certificacion/marcar-pasos.use-case';
import { CargarFoliosDePruebaUseCase } from '../../application/certificacion/set-de-pruebas.use-case';
import { FoliosDePruebaDto, MarcarPasoDto, SistemaGratuitoDto } from './dto/certificacion.dto';

/** El paso de la ruta, si es uno que se marca a mano. */
export function pasoMarcable(paso: string): PasoMarcable {
  if (!(PASOS_MARCABLES as readonly string[]).includes(paso)) {
    throw new BadRequestException({ statusCode: 400, code: 'PASO_DESCONOCIDO', message: 'Ese paso no existe.' });
  }
  return paso as PasoMarcable;
}

/**
 * LA CERTIFICACIÓN DE BOLETA, VISTA POR EL DUEÑO (PRD de la certificación
 * guiada). Vive en la pestaña SII de Configuración: la clave es `config`.
 *
 * Mirar es de cualquiera que entre a esa pestaña; marcar pasos y subir
 * archivos es de un administrador, porque dice que se hizo un trámite ante el
 * SII a nombre del negocio.
 */
@ApiTags('fiscal')
@RequiereModulo('config')
@Controller('fiscal/certificacion')
export class CertificacionController {
  constructor(
    private readonly consultar: ConsultarCertificacionUseCase,
    private readonly marcar: MarcarPasoDeCertificacionUseCase,
    private readonly desmarcar: DesmarcarPasoDeCertificacionUseCase,
    private readonly responder: ResponderSistemaGratuitoUseCase,
    private readonly cargarFolios: CargarFoliosDePruebaUseCase,
  ) {}

  @Get()
  @ApiOperation({ summary: 'En qué va la certificación de boleta del negocio ante el SII' })
  certificacion() {
    return this.consultar.execute(new Date());
  }

  @Post('pasos/:paso')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Marca un paso hecho en el sitio del SII (postulado, set_pedido, revision_pedida, ...)' })
  marcarPaso(@Param('paso') paso: string, @Body() dto: MarcarPasoDto) {
    return this.marcar.execute(pasoMarcable(paso), { dia: dto.dia }, new Date());
  }

  @Delete('pasos/:paso')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Deshace un paso marcado por error' })
  desmarcarPaso(@Param('paso') paso: string) {
    return this.desmarcar.execute(pasoMarcable(paso), new Date());
  }

  @Put('sistema-gratuito')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Si hoy emite en el sistema gratuito del SII' })
  sistemaGratuito(@Body() dto: SistemaGratuitoDto) {
    return this.responder.execute(dto.usa, new Date());
  }

  @Post('folios-de-prueba')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Sube el archivo de folios de boleta del ambiente de pruebas' })
  foliosDePrueba(@Body() dto: FoliosDePruebaDto) {
    return this.cargarFolios.execute(dto.cafXml, new Date());
  }
}
