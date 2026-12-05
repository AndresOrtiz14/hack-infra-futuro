import { Body, Controller, Delete, Get, Logger, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ModuloLibre } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { PlataformaGuard } from '@modules/tenancy/infrastructure/nest/guards/plataforma.guard';
import { PermitidoSinPlan } from '@shared/infrastructure/nest/permitido-sin-plan.decorator';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import {
  ConsultarCertificacionUseCase,
  ListarCertificacionesUseCase,
} from '../../application/certificacion/consultar-certificacion.use-case';
import {
  DesmarcarPasoDeCertificacionUseCase,
  MarcarPasoDeCertificacionUseCase,
} from '../../application/certificacion/marcar-pasos.use-case';
import {
  CargarFoliosDePruebaUseCase,
  ConsultarEstadoDelSetUseCase,
  EmitirSetDePruebasUseCase,
  EnviarReporteDelSetUseCase,
} from '../../application/certificacion/set-de-pruebas.use-case';
import { FoliosDePruebaDto, MarcarPasoDto } from './dto/certificacion.dto';
import { pasoMarcable } from './certificacion.controller';

type ConSesion = { user: { usuarioId: string } };

/**
 * LAS CERTIFICACIONES VISTAS DESDE LA CONSOLA DE LA PLATAFORMA: los pasos que
 * hace HiGestio (emitir el set, preguntar cómo le fue, mandar el reporte de
 * folios) y marcar por el dueño lo que él cuente por otro lado.
 *
 * Cruza negocios a propósito, como toda la consola: el negocio va en la ruta y
 * cada acción corre adentro de ESE negocio, con su emisor, su certificado y sus
 * folios de prueba. Por eso la clase entera va detrás de `PlataformaGuard`.
 */
@ApiTags('plataforma')
@ModuloLibre()
@PermitidoSinPlan()
@UseGuards(PlataformaGuard)
@Controller('plataforma/certificaciones')
export class CertificacionesPlataformaController {
  private readonly logger = new Logger(CertificacionesPlataformaController.name);

  constructor(
    private readonly listar: ListarCertificacionesUseCase,
    private readonly consultar: ConsultarCertificacionUseCase,
    private readonly marcar: MarcarPasoDeCertificacionUseCase,
    private readonly desmarcar: DesmarcarPasoDeCertificacionUseCase,
    private readonly cargarFolios: CargarFoliosDePruebaUseCase,
    private readonly emitirSet: EmitirSetDePruebasUseCase,
    private readonly consultarSet: ConsultarEstadoDelSetUseCase,
    private readonly enviarReporte: EnviarReporteDelSetUseCase,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Las certificaciones de boleta de todos los negocios' })
  certificaciones() {
    return this.listar.execute();
  }

  @Get(':negocioId')
  @ApiOperation({ summary: 'La certificación de un negocio, con lo que le falta para armar el set' })
  certificacion(@Param('negocioId', ParseUUIDPipe) negocioId: string) {
    return TenantContext.run(negocioId, () => this.consultar.execute(new Date()));
  }

  @Post(':negocioId/folios-de-prueba')
  @ApiOperation({ summary: 'Sube los folios de prueba del negocio' })
  foliosDePrueba(
    @Param('negocioId', ParseUUIDPipe) negocioId: string,
    @Body() dto: FoliosDePruebaDto,
    @Req() req: ConSesion,
  ) {
    this.anotar('folios de prueba', negocioId, req);
    return TenantContext.run(negocioId, () => this.cargarFolios.execute(dto.cafXml, new Date()));
  }

  @Post(':negocioId/set')
  @ApiOperation({ summary: 'Emite el set de pruebas de boleta al ambiente de certificación del SII' })
  set(@Param('negocioId', ParseUUIDPipe) negocioId: string, @Req() req: ConSesion) {
    this.anotar('emitir el set', negocioId, req);
    return TenantContext.run(negocioId, () => this.emitirSet.execute(new Date()));
  }

  @Post(':negocioId/set/estado')
  @ApiOperation({ summary: 'Le pregunta al SII cómo le fue al último envío del set' })
  estadoDelSet(@Param('negocioId', ParseUUIDPipe) negocioId: string) {
    return TenantContext.run(negocioId, () => this.consultarSet.execute(new Date()));
  }

  @Post(':negocioId/reporte')
  @ApiOperation({ summary: 'Manda el reporte de consumo de folios del set' })
  reporte(@Param('negocioId', ParseUUIDPipe) negocioId: string, @Req() req: ConSesion) {
    this.anotar('reporte de folios', negocioId, req);
    return TenantContext.run(negocioId, () => this.enviarReporte.execute(new Date()));
  }

  @Post(':negocioId/pasos/:paso')
  @ApiOperation({ summary: 'Marca un paso por el dueño (la aprobación del SII, por ejemplo)' })
  marcarPaso(
    @Param('negocioId', ParseUUIDPipe) negocioId: string,
    @Param('paso') paso: string,
    @Body() dto: MarcarPasoDto,
    @Req() req: ConSesion,
  ) {
    const marcable = pasoMarcable(paso);
    this.anotar(`marcar ${marcable}`, negocioId, req);
    return TenantContext.run(negocioId, () => this.marcar.execute(marcable, { dia: dto.dia }, new Date()));
  }

  @Delete(':negocioId/pasos/:paso')
  @ApiOperation({ summary: 'Deshace un paso marcado por error' })
  desmarcarPaso(
    @Param('negocioId', ParseUUIDPipe) negocioId: string,
    @Param('paso') paso: string,
    @Req() req: ConSesion,
  ) {
    const marcable = pasoMarcable(paso);
    this.anotar(`desmarcar ${marcable}`, negocioId, req);
    return TenantContext.run(negocioId, () => this.desmarcar.execute(marcable, new Date()));
  }

  /** Quién hizo qué sobre qué negocio, como el resto de la consola (O4-RN2). */
  private anotar(accion: string, negocioId: string, req: ConSesion): void {
    this.logger.log(`certificación · ${accion} · negocio ${negocioId} · por ${req.user?.usuarioId ?? 'desconocido'}`);
  }
}
