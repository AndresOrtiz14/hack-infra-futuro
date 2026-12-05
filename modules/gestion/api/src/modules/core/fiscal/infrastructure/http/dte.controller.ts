import { Body, Controller, Get, NotFoundException, Param, Post, Query, StreamableFile } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ConsultarDtePorOrigenUseCase } from '../../application/dte/consultar-dte-por-origen.use-case';
import { ObtenerXmlDteUseCase } from '../../application/dte/obtener-xml-dte.use-case';
import { ObtenerPdfDteUseCase } from '../../application/dte/obtener-pdf-dte.use-case';
import { ObtenerTimbreDteUseCase } from '../../application/dte/obtener-timbre-dte.use-case';
import { renderizarTimbrePdf417 } from '@shared/infrastructure/pdf/timbre-pdf417.renderer';
import { renderizarQr } from '@shared/infrastructure/pdf/qr.renderer';
import { enlaceDeConsulta } from './enlace-de-consulta';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { Auditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EnviarDteAlReceptorUseCase } from '../../application/dte/enviar-dte-al-receptor.use-case';
import { DocumentoTributarioRepository } from '../../domain/repositories/documento-tributario.repository';
import { generarRepresentacionImpresa } from '../sii/representacion-impresa';
import { EnviarAlClienteDto } from './dto/enviar-al-cliente.dto';
import { PermitidoParaVender } from '@shared/infrastructure/nest/permitido-para-vender.decorator';

/**
 * Cara de lectura del DTE: dado el id de un documento comercial (venta/NC/ND),
 * devuelve su folio y estado ante el SII. La EMISIÓN no tiene endpoint: ocurre
 * sola al emitirse la venta (handler de `venta.emitida`).
 */
@ApiTags('fiscal')
@RequiereModulo('ventas', 'notas_credito', 'remitos', 'fiscal')
// Es vender: sigue andando con el plan en pausa (02-11-2026).
@PermitidoParaVender()
@Controller('dte')
export class DteController {
  constructor(
    private readonly consultar: ConsultarDtePorOrigenUseCase,
    private readonly obtenerXmlUseCase: ObtenerXmlDteUseCase,
    private readonly obtenerPdfUseCase: ObtenerPdfDteUseCase,
    private readonly obtenerTimbreUseCase: ObtenerTimbreDteUseCase,
    private readonly enviarAlCliente: EnviarDteAlReceptorUseCase,
    private readonly documentos: DocumentoTributarioRepository,
  ) {}

  /**
   * El timbre (TED) del documento como PDF417 en PNG, para el ticket. 404
   * mientras el XML firmado no exista: la generación es asíncrona y el ticket
   * ya sabe decir "Folio del SII pendiente".
   */
  @Get('por-origen/:origenId/timbre')
  @ApiOperation({ summary: 'Timbre electrónico (TED) del DTE como PDF417 en PNG' })
  async getTimbre(@Param('origenId') origenId: string): Promise<StreamableFile> {
    const ted = await this.obtenerTimbreUseCase.execute(origenId);
    if (!ted) throw new NotFoundException('El documento todavía no tiene timbre');
    const png = await renderizarTimbrePdf417(ted);
    return new StreamableFile(png, { type: 'image/png' });
  }

  /**
   * EL QR DE LA CONSULTA PÚBLICA, en PNG, para el papel térmico.
   *
   * El papel decía "Verifique en www.sii.cl" y nada más: la página donde el
   * comprador ve su boleta existía, pero se abría solo con un identificador
   * largo que el papel no traía. 404 mientras el documento no tenga folio o si
   * el SII lo rechazó: un QR que lleva a una página vacía es peor que ninguno.
   */
  @Get('por-origen/:origenId/qr')
  @ApiOperation({ summary: 'QR con el enlace de la consulta pública del documento, en PNG' })
  async getQr(@Param('origenId') origenId: string): Promise<StreamableFile> {
    const dte = await this.consultar.execute(origenId);
    if (dte === null || dte.folio === null || dte.estado === 'rechazado') {
      throw new NotFoundException('Ese documento todavía no tiene consulta pública');
    }
    const png = await renderizarQr(enlaceDeConsulta(dte.dteId));
    return new StreamableFile(png, { type: 'image/png' });
  }

  @Get('por-origen/:origenId')
  @ApiOperation({ summary: 'DTE (tipo, folio y estado SII) del documento comercial dado' })
  async porOrigen(@Param('origenId') origenId: string) {
    const dte = await this.consultar.execute(origenId);
    if (dte === null) {
      throw new NotFoundException('Ese documento todavía no sale al SII');
    }
    // El enlace que va impreso bajo el QR. `null` sin folio o rechazado, igual
    // que el QR: el papel no promete una página que no muestra nada.
    const conConsulta = dte.folio !== null && dte.estado !== 'rechazado';
    return { ...dte, urlConsulta: conConsulta ? enlaceDeConsulta(dte.dteId) : null };
  }

  @Get('por-origen/:origenId/xml')
  @ApiOperation({ summary: 'Obtener XML del DTE' })
  async getXml(@Param('origenId') origenId: string) {
    const xml = await this.obtenerXmlUseCase.execute(origenId);
    if (!xml) throw new NotFoundException('Ese documento todavía no tiene su versión electrónica');
    return xml;
  }

  @Get('por-origen/:origenId/pdf')
  @ApiOperation({ summary: 'Obtener PDF del DTE. Con copia=cedible, la copia cedible de la factura (con acuse de recibo)' })
  async getPdf(@Param('origenId') origenId: string, @Query('copia') copia?: string) {
    if (copia === 'cedible') {
      // La copia cedible es el papel propio, en cualquier canal: es la que el
      // comerciante imprime para ceder la factura, con el acuse de recibo.
      const documento = await this.documentos.buscarPorOrigen(UniqueEntityId.desde(origenId));
      if (!documento || documento.folio === null) {
        throw new NotFoundException('Ese documento todavía no tiene folio del SII');
      }
      const cedible = await generarRepresentacionImpresa(documento, {
        cedible: true,
        urlConsulta: enlaceDeConsulta(documento.id.toString()),
      });
      return new StreamableFile(cedible, { type: 'application/pdf' });
    }
    const pdf = await this.obtenerPdfUseCase.execute(origenId);
    if (!pdf) throw new NotFoundException('Ese documento todavía no tiene su versión electrónica');
    return new StreamableFile(pdf);
  }

  /**
   * SI LA FACTURA YA LE LLEGÓ AL CLIENTE: a qué correo salió y cuándo, o por
   * qué no salió. `corresponde: false` en la boleta y en lo del consumidor final.
   */
  @Get('por-origen/:origenId/envio-al-cliente')
  @ApiOperation({ summary: 'Estado del envío de la factura o nota al correo de intercambio del cliente' })
  async getEnvioAlCliente(@Param('origenId') origenId: string) {
    const envio = await this.enviarAlCliente.consultar(origenId);
    if (envio === null) throw new NotFoundException('Ese documento todavía no sale al SII');
    return envio;
  }

  /**
   * MANDARLE (DE NUEVO) LA FACTURA AL CLIENTE, con su XML y su PDF. Si viene un
   * correo, queda además en la ficha del cliente como su correo de intercambio.
   */
  @Post('por-origen/:origenId/envio-al-cliente')
  @ApiOperation({ summary: 'Manda la factura o nota al correo de intercambio del cliente' })
  @Auditar({
    que: 'sii.enviado-al-cliente.intento',
    accion: 'fiscal',
    entidad: 'venta',
    objetoId: ({ params }) => params.origenId,
    // Solo cuando NO salió: cuando sale, la anota el evento con el correo.
    si: ({ respuesta }) => (respuesta as { estado?: string } | null)?.estado !== 'enviado',
    detalle: ({ respuesta }) => {
      const r = respuesta as { motivo?: string | null } | null;
      return `Intentó mandarle la factura al cliente y no salió${r?.motivo ? `: ${r.motivo}` : ''}`;
    },
  })
  async postEnvioAlCliente(@Param('origenId') origenId: string, @Body() dto: EnviarAlClienteDto) {
    return this.enviarAlCliente.reenviar(origenId, { correo: dto.correo ?? null });
  }
}
