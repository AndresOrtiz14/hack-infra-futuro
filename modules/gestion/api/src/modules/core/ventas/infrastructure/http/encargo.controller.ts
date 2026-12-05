import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { idDelIntento } from '@shared/infrastructure/id-del-intento';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { Auditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { campo, pesos, texto } from '@modules/identidad/infrastructure/nest/auditoria/textos';
import {
  AbonarEncargoUseCase,
  AnularEncargoUseCase,
  CorregirEncargoUseCase,
  ListarEncargosUseCase,
  MarcarEncargoListoUseCase,
  RetirarEncargoUseCase,
  TomarEncargoUseCase,
} from '../../application/encargo/encargo.use-cases';
import {
  AbonarEncargoDto,
  AnularEncargoDto,
  CorregirEncargoDto,
  RetirarEncargoDto,
  TomarEncargoDto,
} from './dto/encargo.dto';
import { PermitidoParaVender } from '@shared/infrastructure/nest/permitido-para-vender.decorator';
import { RevisarComprobanteInterno } from '../../application/mostrador/comprobante-interno';
import { ConsultarComprobanteUseCase } from '../../application/comprobante/consultar-comprobante.use-case';

/** Cómo se dice cada documento en la bitácora. */
const NOMBRE_DEL_DOCUMENTO: Record<string, string> = {
  boleta: 'boleta',
  factura: 'factura',
  ticket: 'comprobante interno',
};
import { PreguntaPorLaCajaCerrada } from './caja-cerrada-en-encargos.guard';

/**
 * "UNA TORTA PARA EL SÁBADO, TE DEJO LA SEÑA".
 *
 * El encargo NO es una venta todavía: la venta nace cuando el cliente retira.
 * La seña sí es plata que entró, y por eso va a la caja el día que se deja.
 */
@ApiTags('encargos')
@RequiereModulo('encargos')
// Es vender: sigue andando con el plan en pausa (02-11-2026).
@PermitidoParaVender()
@Controller('encargos')
export class EncargoController {
  constructor(
    private readonly tomar: TomarEncargoUseCase,
    private readonly listar: ListarEncargosUseCase,
    private readonly marcarListo: MarcarEncargoListoUseCase,
    private readonly retirar: RetirarEncargoUseCase,
    private readonly anular: AnularEncargoUseCase,
    private readonly abonar: AbonarEncargoUseCase,
    private readonly corregir: CorregirEncargoUseCase,
    private readonly interno: RevisarComprobanteInterno,
    private readonly consultar: ConsultarComprobanteUseCase,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Lo que hay que tener listo, del día más cercano al más lejano' })
  listarEncargos() {
    return this.listar.execute();
  }

  @Post()
  // TOMAR EL ENCARGO QUEDA EN LA BITÁCORA (H10 del 03-12-2026), con su abono.
  @Auditar({
    que: 'encargo.tomado',
    accion: 'crear',
    entidad: 'encargo',
    objetoId: ({ respuesta }) => texto(campo(respuesta, 'id')),
    detalle: ({ body }) =>
      Number(body.senia ?? 0) > 0 ? `Tomó un encargo y dejó un abono de ${pesos(body.senia)}` : 'Tomó un encargo sin abono',
    datos: ({ body, respuesta }) => ({
      senia: Number(body.senia ?? 0),
      medioPago: texto(body.medioPago) || 'efectivo',
      saldo: campo(respuesta, 'saldo') ?? null,
    }),
    // El reintento con la misma clave es el mismo encargo: no se anota dos veces.
    claveUnica: ({ respuesta }) => `encargo.tomado:${texto(campo(respuesta, 'id'))}`,
  })
  // Con la caja cerrada pregunta, como Vender, si deja seña (H6 del 03-12).
  @PreguntaPorLaCajaCerrada((cuerpo) => Number(cuerpo.senia ?? 0) > 0)
  @ApiOperation({ summary: 'Toma el encargo y mete la seña a la caja' })
  tomarEncargo(@Body() dto: TomarEncargoDto, @Req() req: { user?: { esAdmin?: boolean } } = {}) {
    const { claveIdempotencia, ...datos } = dto;
    return this.tomar.execute({
      ...datos,
      // El precio bajo la lista más allá del tope pide la clave de un administrador (H5).
      esAdmin: req.user?.esAdmin === true,
      notas: dto.notas ?? null,
      cuentaId: dto.cuentaId ?? null,
      // Con la clave del intento, el reintento por señal cortada no mete la seña dos veces.
      id: idDelIntento('encargo', claveIdempotencia),
    });
  }

  /**
   * "ERAN DOS TORTAS, NO UNA" (29-11-2026): corrige lo encargado, el día o la
   * nota de un encargo abierto. El abono ya cobrado no se toca; contesta lo que
   * vale ahora y lo que falta.
   */
  @Patch(':id')
  @Auditar({
    que: 'encargo.corregido',
    accion: 'editar',
    entidad: 'encargo',
    objetoId: ({ params }) => params.id,
    detalle: ({ respuesta }) => `Corrigió un encargo: ahora vale ${pesos(Number(campo(respuesta, 'total') ?? 0))}`,
    datos: ({ respuesta }) => ({ total: campo(respuesta, 'total') ?? null, saldo: campo(respuesta, 'saldo') ?? null }),
  })
  @ApiOperation({ summary: 'Corrige lo encargado, el día del retiro o la nota, sin tocar el abono' })
  corregirEncargo(
    @Param('id') id: string,
    @Body() dto: CorregirEncargoDto,
    @Req() req: { user?: { esAdmin?: boolean } } = {},
  ) {
    // Bajar el precio bajo la lista más allá del tope pide la clave de un administrador (H5).
    return this.corregir.execute({ id, ...dto, esAdmin: req.user?.esAdmin === true });
  }

  @Patch(':id/listo')
  @ApiOperation({ summary: 'Ya está hecho y esperando en el mostrador' })
  listo(@Param('id') id: string) {
    return this.marcarListo.execute(id);
  }

  /** Deja otro abono: la plata entra a la caja y baja lo que falta. */
  @Patch(':id/abonar')
  @PreguntaPorLaCajaCerrada(() => true)
  @Auditar({
    que: 'encargo.abono',
    accion: 'cobro',
    entidad: 'encargo',
    objetoId: ({ params }) => params.id,
    detalle: ({ body }) => `Dejó otro abono de ${pesos(body.monto)} para su encargo`,
    datos: ({ body }) => ({ monto: body.monto, medioPago: texto(body.medioPago) || 'efectivo' }),
    // El reintento con la misma clave no suma el abono dos veces, y tampoco lo anota dos veces.
    claveUnica: ({ params, body }) => `encargo.abono:${params.id}:${texto(body.claveIdempotencia)}`,
  })
  @ApiOperation({ summary: 'Suma otro abono a un encargo abierto' })
  abonarEncargo(@Param('id') id: string, @Body() dto: AbonarEncargoDto) {
    return this.abonar.execute({ id, ...dto, cuentaId: dto.cuentaId ?? null });
  }

  /**
   * Cuánto se cobra al entregar, con la promoción que lleve la boleta: la
   * pantalla lo pregunta antes de cobrar, en vez de mostrar el saldo de lista.
   */
  @Get(':id/saldo-del-retiro')
  @ApiOperation({ summary: 'Cuánto se cobra al entregar, con las promociones de la boleta' })
  saldoDelRetiro(@Param('id') id: string, @Query('tipoDocumento') tipoDocumento?: string) {
    const tipo = tipoDocumento === 'boleta' || tipoDocumento === 'factura' || tipoDocumento === 'ticket' ? tipoDocumento : undefined;
    return this.retirar.saldoDelRetiro({ id, tipoDocumento: tipo });
  }

  /**
   * Se lo lleva: sale la venta por el total y se cobra el saldo.
   *
   * Contesta, además de lo de siempre (`ventaId`, `cobrado`, `sobrante`), con
   * qué documento salió y por cuánto (`documento`, `total`), y si fue interno
   * en un negocio que emite, quién lo autorizó (`internoAutorizadoPor`) o si
   * fue la sesión de un administrador (`internoPorAdministrador`).
   */
  @Patch(':id/retirar')
  // Solo si se cobra el saldo: sin medio ni cuenta, la venta sale sin cobrarse.
  @PreguntaPorLaCajaCerrada((cuerpo) => cuerpo.medioPago != null || cuerpo.cuentaId != null)
  // EL RETIRO QUEDA EN LA BITÁCORA (H10 del 03-12-2026): el documento, el total
  // y, si fue interno, quién lo autorizó. Una vez por encargo.
  @Auditar({
    que: 'encargo.retirado',
    accion: 'cobro',
    entidad: 'encargo',
    objetoId: ({ params }) => params.id,
    detalle: ({ respuesta }) => {
      const documento = texto(campo(respuesta, 'documento')) || 'boleta';
      const base = `Entregó un encargo con ${NOMBRE_DEL_DOCUMENTO[documento] ?? documento} por ${pesos(campo(respuesta, 'total'))}`;
      if (campo(respuesta, 'internoPorAdministrador') === true) return `${base}, sin boleta, siendo administrador`;
      if (campo(respuesta, 'internoAutorizadoPor') !== undefined) return `${base}, sin boleta, con la clave de un administrador`;
      return base;
    },
    datos: ({ respuesta }) => ({
      ventaId: campo(respuesta, 'ventaId') ?? null,
      documento: campo(respuesta, 'documento') ?? null,
      total: campo(respuesta, 'total') ?? null,
      cobrado: campo(respuesta, 'cobrado') ?? null,
      internoAutorizadoPor: campo(respuesta, 'internoAutorizadoPor') ?? null,
      internoPorAdministrador: campo(respuesta, 'internoPorAdministrador') === true,
    }),
    claveUnica: ({ params }) => `encargo.retirado:${params.id}`,
  })
  @ApiOperation({ summary: 'Lo retira: emite la venta y cobra el saldo' })
  async retirarEncargo(
    @Param('id') id: string,
    @Body() dto: RetirarEncargoDto,
    @Req() req: { user?: { esAdmin?: boolean } } = {},
  ) {
    // RETIRAR ES VENDER (hallazgo D de la revisión del 30-11): con comprobante
    // interno, en un negocio que emite con el SII, pasa por la misma revisión
    // que Vender. ENTREGAR SIN BOLETA CON CLAVE (H8 del 03-12-2026): trae la
    // autorización que dio un administrador (`POST /mostrador/autorizar-interno`),
    // que se gasta en este encargo; el administrador conectado no la necesita
    // (H11). El reintento de un retiro cuya venta interna ya salió pasa, con la
    // clave del retiro que vale hoy (H3).
    const tipoDocumento = dto.tipoDocumento ?? 'boleta';
    const interno = await this.interno.revisar(tipoDocumento, {
      id: dto.autorizacionInternoId ?? null,
      usadaPor: `encargo:${id}`,
      claveIdempotencia: await this.retirar.claveDelRetiro(id),
      esAdmin: req.user?.esAdmin === true,
    });
    const { autorizacionInternoId: _autorizacion, ...datos } = dto;
    const hecho = await this.retirar.execute({
      id,
      ...datos,
      cuentaId: dto.cuentaId ?? null,
      // Parado en otro local no se entrega: el abono está en la caja del suyo (H12).
      localDeLaSesion: SucursalContext.filtro(),
    });
    const venta = await this.consultar.execute(hecho.ventaId);
    return {
      ...hecho,
      documento: venta?.tipoDocumento ?? tipoDocumento,
      total: venta?.totales.total ?? null,
      ...(interno !== undefined
        ? interno.porAdministrador
          ? { internoPorAdministrador: true }
          : { internoAutorizadoPor: interno.autorizadoPor }
        : {}),
    };
  }

  @Patch(':id/anular')
  @Auditar({
    que: 'encargo.anulado',
    accion: 'anular',
    entidad: 'encargo',
    objetoId: ({ params }) => params.id,
    detalle: ({ respuesta }) => {
      const senia = Number(campo(respuesta, 'senia') ?? 0);
      if (senia <= 0) return 'Anuló un encargo';
      const devuelto = campo(respuesta, 'abonoDevuelto');
      if (devuelto === true) return `Anuló un encargo y devolvió el abono de ${pesos(senia)}, que salió de la caja`;
      if (devuelto === false) return `Anuló un encargo y el negocio se quedó con el abono de ${pesos(senia)}`;
      return `Anuló un encargo; el abono de ${pesos(senia)} quedó en la caja`;
    },
    datos: ({ respuesta }) => ({
      senia: campo(respuesta, 'senia') ?? 0,
      abonoDevuelto: campo(respuesta, 'abonoDevuelto') ?? null,
    }),
    claveUnica: ({ params }) => `encargo.anulado:${params.id}`,
  })
  @ApiOperation({ summary: 'No lo vino a buscar, o lo canceló' })
  anularEncargo(
    @Param('id') id: string,
    @Body() dto: AnularEncargoDto = {},
    @Req() req: { user?: { esAdmin?: boolean } } = {},
  ) {
    return this.anular.execute(id, {
      ...dto,
      // Devolver el abono saca plata: el administrador no necesita clave, el resto sí.
      esAdmin: req.user?.esAdmin === true,
      cuentaId: dto?.cuentaId ?? null,
      // Parado en otro local no se anula: la plata está en la caja del suyo.
      localDeLaSesion: SucursalContext.filtro(),
    });
  }
}
