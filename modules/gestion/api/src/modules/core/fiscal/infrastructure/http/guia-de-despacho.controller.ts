import { Controller, Get, NotFoundException, Param, ParseUUIDPipe, StreamableFile } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ModuloDelNegocio, RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { ConsultarGuiaElectronicaUseCase } from '../../application/dte/consultar-guia-electronica.use-case';
import { ConsultarDtePorOrigenUseCase } from '../../application/dte/consultar-dte-por-origen.use-case';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DocumentoTributarioRepository } from '../../domain/repositories/documento-tributario.repository';
import { generarRepresentacionImpresa } from '../sii/representacion-impresa';
import { enlaceDeConsulta } from './enlace-de-consulta';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';

/**
 * LA GUÍA DE DESPACHO ELECTRÓNICA, vista desde Despachos y Traspasos
 * (24-10-2026). Solo lee: la guía se emite sola al despachar o al enviar el
 * traspaso.
 *
 * Aparte de `DteController` porque la pide quien trabaja con traspasos, que no
 * tiene por qué tener el módulo de ventas.
 */
@ApiTags('fiscal')
@RequiereModulo('remitos', 'traspasos', 'inventario')
// Las guías son de un despacho o de un traspaso: con los dos apagados no se
// leen, aunque se llegue con Stock (#156).
@ModuloDelNegocio('remitos', 'traspasos')
@Controller('fiscal/guias')
export class GuiaDeDespachoController {
  constructor(
    private readonly estado: ConsultarGuiaElectronicaUseCase,
    private readonly porOrigen: ConsultarDtePorOrigenUseCase,
    private readonly documentos: DocumentoTributarioRepository,
  ) {}

  @Get('estado')
  @ApiOperation({ summary: 'Si las guías salen electrónicas al SII, y si no, por qué' })
  consultarEstado() {
    return this.estado.execute(new Date());
  }

  /** La guía electrónica de un despacho o un traspaso; 404 si salió interna. */
  @Get(':origenId')
  @ApiOperation({ summary: 'La guía electrónica de un despacho o traspaso: folio y estado ante el SII' })
  async deUnOrigen(@Param('origenId', ParseUUIDPipe) origenId: string) {
    const dte = await this.porOrigen.execute(origenId);
    if (dte === null || dte.tipoDte !== TipoDte.GUIA_DESPACHO.codigo) {
      throw new NotFoundException('Esta guía salió interna: no tiene guía electrónica en el SII.');
    }
    return dte;
  }

  /**
   * El papel de la guía, armado desde el documento timbrado, en hoja carta
   * (25-10-2026) y en cualquier modo de emisión: es el que acompaña a la
   * mercadería en el camión y firma quien la recibe.
   */
  @Get(':origenId/pdf')
  @ApiOperation({ summary: 'El papel de la guía electrónica' })
  async papel(@Param('origenId', ParseUUIDPipe) origenId: string): Promise<StreamableFile> {
    const documento = await this.documentos.buscarPorOrigen(UniqueEntityId.desde(origenId));
    if (documento === null || documento.tipoDte.codigo !== TipoDte.GUIA_DESPACHO.codigo || documento.folio === null) {
      throw new NotFoundException('Esta guía salió interna: no tiene guía electrónica en el SII.');
    }
    const pdf = await generarRepresentacionImpresa(documento, { urlConsulta: enlaceDeConsulta(documento.id.toString()) });
    return new StreamableFile(pdf, {
      type: 'application/pdf',
      disposition: `inline; filename="guia-${documento.folio.valor}.pdf"`,
    });
  }
}
