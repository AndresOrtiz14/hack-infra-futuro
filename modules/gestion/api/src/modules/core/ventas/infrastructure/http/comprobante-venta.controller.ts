import { Body, Controller, Delete, Get, Header, Headers, NotFoundException, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
// Envases apagado corta los cascos (#32): ver `trae-cascos.ts`.
import { ModuloDelNegocio, ModuloDelNegocioSi } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { traeCascos } from './trae-cascos';
import { CrearComprobanteBorradorUseCase } from '../../application/comprobante/crear-comprobante-borrador.use-case';
import { AgregarLineaVentaUseCase } from '../../application/comprobante/agregar-linea-venta.use-case';
import { QuitarLineaVentaUseCase } from '../../application/comprobante/quitar-linea-venta.use-case';
import { ActualizarLineaVentaUseCase } from '../../application/comprobante/actualizar-linea-venta.use-case';
import { EmitirComprobanteUseCase } from '../../application/comprobante/emitir-comprobante.use-case';
import { AnularVentaConDevolucionUseCase } from '../../application/comprobante/anular-venta-con-devolucion.use-case';
import { AnularVentaDto } from './dto/anular-venta.dto';
import { ClonarComprobanteUseCase } from '../../application/comprobante/clonar-comprobante.use-case';
import { ReenviarAlSiiUseCase } from '../../application/comprobante/reenviar-al-sii.use-case';
import { ReenviarRechazadasUseCase } from '../../application/comprobante/reenviar-rechazadas.use-case';
import { ReenviarAlSiiDto, ReenviarRechazadasDto } from './dto/reenviar-al-sii.dto';
import { ConsultarComprobanteUseCase } from '../../application/comprobante/consultar-comprobante.use-case';
import { ListarComprobantesUseCase } from '../../application/comprobante/listar-comprobantes.use-case';
import { ObtenerPdfComprobanteUseCase } from '../../application/comprobante/obtener-pdf-comprobante.use-case';
import { CrearComprobanteDto } from './dto/crear-comprobante.dto';
import { AgregarPackUseCase } from '../../application/comprobante/agregar-pack.use-case';
import { AgregarEnUnidadAlternativaUseCase } from '../../application/comprobante/agregar-en-unidad-alternativa.use-case';
import { AgregarPackDto } from './dto/agregar-pack.dto';
import { AgregarEnUnidadAlternativaDto } from './dto/agregar-en-unidad-alternativa.dto';
import { AgregarConEnvaseUseCase } from '../../application/comprobante/agregar-con-envase.use-case';
import { AgregarConEnvaseDto } from './dto/agregar-con-envase.dto';
import { AgregarLineaDto } from './dto/agregar-linea.dto';
import { ActualizarLineaDto } from './dto/actualizar-linea.dto';
import { ListarVentasDto } from './dto/listar-ventas.dto';
import { ResumenVentasQuery } from '../persistence/typeorm/resumen-ventas.query';
import { LocalDeDocumentosQuery } from '../persistence/typeorm/local-de-documentos.query';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { RegistrarVentaDeLaCajaUseCase } from '../../application/caja/registrar-venta-de-la-caja.use-case';
import { VentaDeLaCajaDto } from './dto/venta-de-la-caja.dto';
import { PermitidoParaVender } from '@shared/infrastructure/nest/permitido-para-vender.decorator';
import { PermitidoConFolioImpreso } from '@shared/infrastructure/nest/permitido-con-folio-impreso.decorator';
import { TurnoDeCajaPort } from '../../application/ports/turno-de-caja.port';
import {
  hayQuePreguntarPorLaCajaCerrada,
  laCajaFrenaLaVenta,
} from '../../application/comprobante/caja-cerrada-al-vender';
import { CajaCerradaAlVenderException } from '../../ventas.exceptions';
import { RevisarComprobanteInterno } from '../../application/mostrador/comprobante-interno';
import { Auditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { campo, texto } from '@modules/identidad/infrastructure/nest/auditoria/textos';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';

/**
 * Endpoints de ventas (boleta/factura) del tenant activo (lo resuelve el
 * AuthContextMiddleware). El controller solo traduce HTTP ↔ caso de uso: crea el
 * borrador, edita sus ítems, emite/anula y consulta. Un documento emitido es
 * inmutable (RN-06): las rutas de ítems solo operan sobre el borrador.
 */
@ApiTags('ventas')
@RequiereModulo('ventas')
// Es vender: sigue andando con el plan en pausa (02-11-2026).
@PermitidoParaVender()
@Controller('ventas')
export class ComprobanteController {
  constructor(
    private readonly crear: CrearComprobanteBorradorUseCase,
    private readonly agregarItem: AgregarLineaVentaUseCase,
    private readonly quitarItem: QuitarLineaVentaUseCase,
    private readonly actualizarItem: ActualizarLineaVentaUseCase,
    private readonly emitir: EmitirComprobanteUseCase,
    private readonly anular: AnularVentaConDevolucionUseCase,
    private readonly clonar: ClonarComprobanteUseCase,
    private readonly consultar: ConsultarComprobanteUseCase,
    private readonly listar: ListarComprobantesUseCase,
    private readonly obtenerPdf: ObtenerPdfComprobanteUseCase,
    private readonly agregarPackUseCase: AgregarPackUseCase,
    private readonly agregarEnUnidadAlternativaUseCase: AgregarEnUnidadAlternativaUseCase,
    private readonly agregarConEnvaseUseCase: AgregarConEnvaseUseCase,
    private readonly resumen: ResumenVentasQuery,
    private readonly locales: LocalDeDocumentosQuery,
    private readonly reenviar: ReenviarAlSiiUseCase,
    private readonly reenviarRechazadas: ReenviarRechazadasUseCase,
    private readonly ventaDeLaCaja: RegistrarVentaDeLaCajaUseCase,
    private readonly turnoDeCaja: TurnoDeCajaPort,
    private readonly interno: RevisarComprobanteInterno,
  ) {}

  // Con Envases apagado no se cobran cascos (#32).
  @ModuloDelNegocioSi('envases_retornables', traeCascos)
  @Post()
  // El administrador conectado abre una venta interna sin escribir su clave
  // (H11 del 03-12-2026), y la bitácora lo anota igual.
  @Auditar({
    que: 'venta.interno-del-administrador',
    accion: 'crear',
    entidad: 'venta',
    si: ({ respuesta }) => campo(respuesta, 'internoPorAdministrador') === true,
    objetoId: ({ respuesta }) => texto(campo(respuesta, 'id')),
    detalle: () => 'Abrió una venta sin boleta (comprobante interno) siendo administrador, sin pedir clave',
    claveUnica: ({ respuesta }) => `venta.interno-del-administrador:${texto(campo(respuesta, 'id'))}`,
  })
  @ApiOperation({ summary: 'Abre una venta en borrador (boleta o factura)' })
  async crearBorrador(
    @Body() dto: CrearComprobanteDto,
    @Headers('idempotency-key') claveHeader: string | undefined,
    @Req() req: { user?: { esAdmin?: boolean } },
  ) {
    // Antes de abrir el borrador, y no al cobrar: cortar el cobro dejaría la
    // boleta emitida con la plata en la mano y sin entrar a ninguna caja.
    if (
      hayQuePreguntarPorLaCajaCerrada(dto) &&
      laCajaFrenaLaVenta(await this.turnoDeCaja.estadoEnElLocal())
    ) {
      throw new CajaCerradaAlVenderException();
    }
    // VENDER SIN BOLETA, en un negocio que emite con el SII, pide la clave de
    // un administrador (ver `comprobante-interno.ts`). La gasta este intento de
    // cobro: su reintento, con la misma clave, pasa de nuevo.
    const clave = dto.claveIdempotencia ?? claveHeader;
    const interno = await this.interno.revisar(dto.tipoDocumento, {
      id: dto.autorizacionInternoId,
      usadaPor: clave ? `cobro:${clave}` : `venta:${UniqueEntityId.crear().toString()}`,
      // El reintento de una venta que ya entró no se vuelve a juzgar (hallazgo E).
      claveIdempotencia: clave,
      // El administrador conectado no escribe su propia clave (H11).
      esAdmin: req.user?.esAdmin === true,
    });
    const creada = await this.crear.execute({
      tipoDocumento: dto.tipoDocumento,
      clienteId: dto.clienteId,
      fecha: dto.fecha,
      formaPago: dto.formaPago,
      lineas: dto.lineas,
      // Se acepta por header (el estándar de la industria) o por body, para no
      // obligar a ningún cliente a una sola forma.
      claveIdempotencia: dto.claveIdempotencia ?? claveHeader,
      remitoOrigenId: dto.remitoOrigenId,
      autorizacionDescuentoId: dto.autorizacionDescuentoId ?? null,
      // El precio que llega de afuera se compara con el catálogo para el tope
      // del descuento. La factura de una guía cobra los precios de la guía.
      compararConLaLista: dto.remitoOrigenId === undefined || dto.remitoOrigenId === null,
      // La venta sin costo la abre un administrador, o quien traiga su autorización.
      esAdmin: req.user?.esAdmin === true,
    });
    // Solo cuando pasó por ser administrador: la respuesta de siempre no cambia.
    return interno?.porAdministrador === true && creada.yaExistia !== true
      ? { ...creada, internoPorAdministrador: true }
      : creada;
  }

  /**
   * LA VENTA DE LA CAJA INSTALADA, ENTERA (30-10-2026): borrador, emisión,
   * cobros y redondeo en una sola llamada idempotente, a la hora en que de
   * verdad se hizo. Ver `RegistrarVentaDeLaCajaUseCase`.
   */
  @Post('de-la-caja')
  // La boleta que ya salió impresa con su folio sube aunque el plan haya vencido (28-11-2026).
  @PermitidoConFolioImpreso()
  @ApiOperation({
    summary:
      'Registra una venta completa de la caja instalada (con o sin internet), a la hora en que se hizo',
  })
  registrarVentaDeLaCaja(@Body() dto: VentaDeLaCajaDto) {
    return this.ventaDeLaCaja.execute({
      claveIdempotencia: dto.claveIdempotencia,
      hechaEn: dto.hechaEn,
      enviadaEn: dto.enviadaEn,
      tipoDocumento: dto.tipoDocumento,
      clienteId: dto.clienteId,
      lineas: dto.lineas,
      autorizacionDescuentoId: dto.autorizacionDescuentoId ?? null,
      autorizacionInternoId: dto.autorizacionInternoId ?? null,
      pagos: dto.pagos.map((pago) => ({
        medioPago: pago.medioPago,
        monto: pago.monto,
        cuentaDestinoId: pago.cuentaDestinoId,
      })),
      redondeoEfectivo: dto.redondeoEfectivo,
      folio: dto.folio,
      dispositivoId: dto.dispositivoId,
    });
  }

  @ModuloDelNegocio('envases_retornables')
  @Post(':id/lineas/envase')
  @ApiOperation({ summary: 'Agrega el producto cobrando la garantía de los envases no devueltos' })
  agregarConEnvase(@Param('id') id: string, @Body() dto: AgregarConEnvaseDto) {
    return this.agregarConEnvaseUseCase.execute({
      documentoId: id,
      productoId: dto.productoId,
      cantidad: dto.cantidad,
      envasesDevueltos: dto.envasesDevueltos ?? 0,
    });
  }

  @Post(':id/lineas/pack')
  @ApiOperation({ summary: 'Agrega una línea vendiendo el producto por pack (caja de 6, etc.)' })
  agregarPack(@Param('id') id: string, @Body() dto: AgregarPackDto) {
    return this.agregarPackUseCase.execute({
      documentoId: id,
      productoId: dto.productoId,
      packs: dto.packs,
    });
  }

  /** "Tres paltas" cuando el producto se lleva por kilo. */
  @Post(':id/lineas/unidad-alternativa')
  @ApiOperation({ summary: 'Agrega una línea vendiendo el producto en su segunda unidad' })
  agregarEnUnidadAlternativa(
    @Param('id') id: string,
    @Body() dto: AgregarEnUnidadAlternativaDto,
  ) {
    return this.agregarEnUnidadAlternativaUseCase.execute({
      documentoId: id,
      productoId: dto.productoId,
      cantidad: dto.cantidad,
    });
  }

  @ModuloDelNegocioSi('envases_retornables', traeCascos)
  @Post(':id/lineas')
  @ApiOperation({ summary: 'Agrega una línea al borrador de la venta' })
  agregar(@Param('id') id: string, @Body() dto: AgregarLineaDto) {
    return this.agregarItem.execute({
      documentoId: id,
      linea: { ...dto.linea, productoId: dto.linea.productoId ?? undefined },
    });
  }

  @Patch(':id/lineas/:lineaId')
  @ApiOperation({ summary: 'Actualiza una línea del borrador de la venta' })
  actualizar(@Param('id') id: string, @Param('lineaId') lineaId: string, @Body() dto: ActualizarLineaDto) {
    return this.actualizarItem.execute({
      documentoId: id,
      lineaId,
      cambios: dto,
    });
  }

  @Delete(':id/lineas/:lineaId')
  @ApiOperation({ summary: 'Quita una línea del borrador de la venta' })
  quitar(@Param('id') id: string, @Param('lineaId') lineaId: string) {
    return this.quitarItem.execute({
      documentoId: id,
      lineaId,
    });
  }

  @Post(':id/emitir')
  @ApiOperation({ summary: 'Emite la venta: asigna correlativo, congela el receptor y publica comprobante.emitido' })
  emitirVenta(@Param('id') id: string) {
    return this.emitir.execute({ documentoId: id });
  }

  /**
   * Descarta un borrador, o anula una venta que el SII rechazó devolviendo la
   * plata. La rechazada pide `formaDevolucion` y, si la sesión no es de un
   * administrador, la `clave` de uno. La bitácora lo anota por el evento
   * `comprobante.anulado` (que nunca lleva la clave).
   */
  @Post(':id/anular')
  @ApiOperation({ summary: 'Descarta un borrador o anula una venta rechazada devolviendo la plata (publica comprobante.anulado)' })
  anularVenta(
    @Param('id') id: string,
    @Body() dto: AnularVentaDto,
    @Req() req: { user?: { esAdmin?: boolean } },
  ) {
    return this.anular.execute({
      documentoId: id,
      formaDevolucion: dto?.formaDevolucion ?? null,
      clave: dto?.clave ?? null,
      esAdmin: req.user?.esAdmin === true,
    });
  }

  /**
   * VOLVER A MANDAR AL SII UNA VENTA QUE RECHAZÓ, con folio nuevo: igual que
   * antes (hasta dos veces) o con los datos del cliente corregidos. Gasta un
   * folio y anula otro: lo hace un administrador, o quien no lo es con la
   * `clave` de uno (igual que anular). La bitácora lo anota por el evento
   * `comprobante.reenviado`.
   */
  @Post(':id/reenviar')
  @ApiOperation({ summary: 'Vuelve a mandar al SII una venta rechazada, con folio nuevo y el cliente corregido si se manda' })
  reenviarAlSii(
    @Param('id') id: string,
    @Body() dto: ReenviarAlSiiDto,
    @Req() req: { user?: { esAdmin?: boolean } },
  ) {
    return this.reenviar.execute({
      documentoId: id,
      receptor: dto?.receptor ?? null,
      esAdmin: req.user?.esAdmin === true,
      clave: dto?.clave ?? null,
    });
  }

  /**
   * "VOLVER A ENVIAR TODAS": cuando el SII rechaza un sobre entero, se manda
   * de nuevo cada venta rechazada (sin cambios, con su tope de dos). Un solo
   * tramo a propósito: `rechazadas/reenviar` lo habría tomado `:id/reenviar`.
   */
  @Post('reenviar-rechazadas')
  @ApiOperation({ summary: 'Vuelve a mandar al SII todas las ventas rechazadas, sin cambios (administrador o su clave)' })
  reenviarTodas(@Body() dto: ReenviarRechazadasDto, @Req() req: { user?: { esAdmin?: boolean } }) {
    return this.reenviarRechazadas.execute({ esAdmin: req.user?.esAdmin === true, clave: dto?.clave ?? null });
  }

  @Post(':id/clonar')
  @ApiOperation({ summary: 'Clona una venta rechazada a un borrador nuevo para corregir y reintentar' })
  clonarVenta(@Param('id') id: string) {
    return this.clonar.execute({ documentoId: id });
  }

  @Get()
  @ApiOperation({
    summary: 'Lista una página de ventas del tenant con sus totales derivados',
    description:
      'Devuelve { items, total, limite, offset }. Sin filtros trae las más recientes hasta el límite por defecto: el historial completo NO se descarga nunca de una vez.',
  })
  listarVentas(@Query() filtros: ListarVentasDto) {
    return this.listar.execute({
      desde: filtros.desde !== undefined ? new Date(filtros.desde) : undefined,
      hasta: filtros.hasta !== undefined ? new Date(filtros.hasta) : undefined,
      estados: filtros.estado,
      busca: filtros.busca,
      medioPago: filtros.medioPago,
      vendedorId: filtros.vendedorId,
      clienteId: filtros.clienteId,
      limite: filtros.limite,
      offset: filtros.offset,
    });
  }

  /**
   * CUÁNTO SE VENDIÓ con el filtro entero, y no con la página que se ve.
   *
   * Va ANTES de `@Get(':id')`: Nest resuelve las rutas en el orden en que se
   * declaran, y si no, "resumen" se leería como el id de una venta.
   *
   * Recibe los mismos parámetros que `GET /ventas` (el mismo DTO), así que la
   * pantalla manda la misma consulta a los dos endpoints. `limite` y `offset`
   * se aceptan y se ignoran: son de la página, no del filtro.
   *
   * Responde la pregunta de la tarjeta "Vendido" de Mis ventas, no "cuánto suma
   * la tabla": sin `?estado` cuentan solo los documentos vigentes (emitida y
   * congelada) y a cada uno se le resta lo devuelto con notas de crédito. El
   * porqué de cada parte está en `ResumenVentasQuery`.
   *
   * EL BUSCADOR TAMBIÉN LLEGA ACÁ (`?busca=`), con el mismo criterio que el
   * listado: antes se resolvía del lado del cliente sobre las 100 filas
   * cargadas, así que la tabla mostraba una cosa y el número grande otra. Ahora
   * los dos endpoints miran las mismas ventas, y el resumen devuelve el texto
   * que aplicó para que la pantalla sepa que le entendieron.
   */
  @Get('resumen')
  @ApiOperation({
    summary: 'Cuánto se vendió con el filtro completo, sin paginar',
    description:
      'Devuelve { cantidad, monto }: la cifra "Vendido" de Mis ventas para el filtro entero. ' +
      'Mismos filtros que GET /ventas. Sin ?estado cuentan solo los documentos vigentes ' +
      '(emitida y congelada), y a cada uno se le descuenta lo acreditado con notas de crédito ' +
      'emitidas o congeladas. El total de cada documento es neto + exento + IVA. Acepta el mismo ' +
      '?busca que GET /ventas y devuelve en `busca` el texto que aplicó.',
  })
  resumenDeVentas(@Query() filtros: ListarVentasDto) {
    return this.resumen.delFiltro({
      desde: filtros.desde !== undefined ? new Date(filtros.desde) : undefined,
      hasta: filtros.hasta !== undefined ? new Date(filtros.hasta) : undefined,
      estados: filtros.estado,
      busca: filtros.busca,
      medioPago: filtros.medioPago,
      vendedorId: filtros.vendedorId,
    });
  }

  @Get(':id')
  @ApiOperation({ summary: 'Consulta una venta con sus totales derivados' })
  async consultarVenta(@Param('id') id: string) {
    const venta = await this.consultar.execute(id);
    if (venta == null) {
      throw new NotFoundException(`Venta ${id} no encontrada`);
    }
    // El local de la venta: desde "Todos los locales", la nota de crédito
    // propone hacerse ahí.
    const locales = await this.locales.deVentas([id]);
    return { ...venta, sucursalId: locales.get(id) ?? null };
  }

  /**
   * El comprobante en papel de 80 mm, para entregárselo al cliente o guardarlo.
   *
   * NO es el PDF del DTE (eso es `GET /dte/por-origen/:id/pdf`, en fiscal, y lo
   * produce el proveedor). Este lo genera Gestio, y existe porque hay dos casos
   * donde el otro nunca va a estar: el comprobante INTERNO no genera DTE, y en
   * modo simulado el adapter del proveedor directamente lanza.
   */
  @Get(':id/comprobante.pdf')
  @ApiOperation({ summary: 'PDF del comprobante en papel de 80 mm (no es el PDF del DTE)' })
  @Header('Content-Type', 'application/pdf')
  async comprobantePdf(@Param('id') id: string, @Res() res: Response) {
    const pdf = await this.obtenerPdf.execute(id);
    // `inline` y no `attachment`: se abre en una pestaña y desde ahí se imprime
    // o se guarda, que es lo que hace el que atiende el mostrador.
    res.setHeader('Content-Disposition', `inline; filename="comprobante-${id}.pdf"`);
    res.end(pdf);
  }

}
