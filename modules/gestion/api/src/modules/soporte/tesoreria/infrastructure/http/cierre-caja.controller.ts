import { CierreCajaRepository } from '../../domain/repositories/cierre-caja.repository';
import { Body, Controller, Get, NotFoundException, Param, Patch, Post, Put, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { tope } from '@shared/infrastructure/nest/topes-de-intentos';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AbrirCajaUseCase } from '../../application/cierre-caja/abrir-caja.use-case';
import { CerrarCajaUseCase } from '../../application/cierre-caja/cerrar-caja.use-case';
import { ConsultarCajaAbiertaUseCase } from '../../application/cierre-caja/consultar-caja-abierta.use-case';
import { ConsultarArqueoUseCase } from '../../application/cierre-caja/consultar-arqueo.use-case';
import { arqueoACiegas } from '../../application/caja-a-ciegas';
import { DetalleDelTurnoAbiertoException } from '../../tesoreria.exceptions';
import { ListarCierresUseCase } from '../../application/cierre-caja/listar-cierres.use-case';
import { ListarDescuadrePorPersonaUseCase } from '../../application/cierre-caja/listar-descuadre-por-persona.use-case';
import { ConsultarDetalleDeCierreUseCase } from '../../application/cierre-caja/consultar-detalle-de-cierre.use-case';
import {
  GuardarFotoDeVoucherUseCase,
  ObtenerFotoDeVoucherUseCase,
} from '../../application/cierre-caja/foto-de-voucher.use-cases';
import { FOTO_DE_VOUCHER_MAX_BYTES } from '../../application/ports/foto-de-voucher.port';
import { finDelDiaChileno, inicioDelDiaChileno } from '@shared/domain/dia-chileno';
import { AbrirCajaDto } from './dto/abrir-caja.dto';
import { CerrarCajaDto } from './dto/cerrar-caja.dto';
import { ReabrirCierreDto } from './dto/reabrir-cierre.dto';
import { ReabrirCierreUseCase } from '../../application/cierre-caja/reabrir-cierre.use-case';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { PermitidoSinPlan } from '@shared/infrastructure/nest/permitido-sin-plan.decorator';
import { Auditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { campo, pesos, texto } from '@modules/identidad/infrastructure/nest/auditoria/textos';
import { PermitidoParaVender } from '@shared/infrastructure/nest/permitido-para-vender.decorator';

/**
 * Cuántas veces por minuto, desde una IP, se puede mandar la clave de
 * supervisor para reabrir. El tope de verdad es por usuario (en identidad);
 * este frena al que reparte el intento entre varias sesiones. Mismo valor en
 * `cuenta.controller.ts`.
 */
const CLAVES_DE_SUPERVISOR_POR_MINUTO = tope(10);

/**
 * Endpoints del cierre de caja diario del tenant activo (lo resuelve el
 * AuthContextMiddleware). El controller solo traduce HTTP ↔ caso de uso.
 */
@ApiTags('tesoreria')
@RequiereModulo('tesoreria')
// Es vender: sigue andando con el plan en pausa (02-11-2026).
@PermitidoParaVender()
@Controller('cierre-caja')
export class CierreCajaController {
  constructor(
    private readonly abrir: AbrirCajaUseCase,
    private readonly cerrar: CerrarCajaUseCase,
    private readonly consultarAbierta: ConsultarCajaAbiertaUseCase,
    private readonly consultarArqueo: ConsultarArqueoUseCase,
    private readonly listar: ListarCierresUseCase,
    private readonly descuadrePorPersona: ListarDescuadrePorPersonaUseCase,
    private readonly detalle: ConsultarDetalleDeCierreUseCase,
    private readonly guardarFoto: GuardarFotoDeVoucherUseCase,
    private readonly obtenerFoto: ObtenerFotoDeVoucherUseCase,
    private readonly reabrir: ReabrirCierreUseCase,
    private readonly cierres: CierreCajaRepository,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Historial de cierres, del más nuevo al más viejo, con filtros (C5)' })
  @ApiQuery({ name: 'cuentaId', required: false })
  @ApiQuery({ name: 'desde', required: false, description: 'YYYY-MM-DD' })
  @ApiQuery({ name: 'hasta', required: false, description: 'YYYY-MM-DD' })
  @ApiQuery({ name: 'usuarioCierreId', required: false })
  @ApiQuery({ name: 'soloConDescuadre', required: false, description: 'true para solo los que descuadraron' })
  @ApiQuery({ name: 'limite', required: false })
  historial(
    @Query('cuentaId') cuentaId?: string,
    @Query('desde') desde?: string,
    @Query('hasta') hasta?: string,
    @Query('usuarioCierreId') usuarioCierreId?: string,
    @Query('soloConDescuadre') soloConDescuadre?: string,
    @Query('limite') limite?: string,
  ) {
    return this.listar.execute(
      {
        cuentaId: cuentaId || undefined,
        desde: desde ? inicioDelDiaChileno(desde) : undefined,
        hasta: hasta ? finDelDiaChileno(hasta) : undefined,
        usuarioCierreId: usuarioCierreId || undefined,
        soloConDescuadre: soloConDescuadre === 'true' || soloConDescuadre === '1',
      },
      limite ? Number(limite) : undefined,
    );
  }

  @Get('descuadre-por-persona')
  @ApiOperation({ summary: 'Cómo viene cuadrando cada persona en los últimos días' })
  @ApiQuery({ name: 'dias', required: false })
  descuadres(@Query('dias') dias?: string) {
    return this.descuadrePorPersona.execute(dias ? Number(dias) : undefined);
  }

  /**
   * ¿HAY TURNO ABIERTO EN EL LOCAL? SÍ O NO, Y NADA MÁS.
   *
   * Existe para el mostrador. El POS avisa "la caja está cerrada: puedes vender
   * igual, pero lo que entre no va al cuadre", y para saberlo preguntaba por
   * `/cierre-caja/abierta`, que es del módulo Caja: al cajero —que tiene Ventas
   * y no Caja— le contestaba 403, el aviso no se enteraba y quedaba puesto todo
   * el día aunque el dueño hubiera abierto la caja a las ocho de la mañana. Un
   * cartel que miente todos los días deja de leerse, y el día que la caja de
   * verdad está cerrada nadie lo mira.
   *
   * Contesta un booleano y no el turno porque el mostrador no necesita más: con
   * cuánto se abrió la caja y a nombre de quién son números de Caja, y el que
   * no tiene Caja no los ve. `/cierre-caja/abierta` sigue como estaba, para la
   * pantalla que sí arquea.
   */
  @Get('hay-turno')
  @RequiereModulo('tesoreria', 'ventas')
  @ApiOperation({ summary: 'Si el local tiene un turno de caja abierto (sin los datos del turno)' })
  async hayTurnoAbierto(): Promise<{ abierto: boolean; usaCaja: boolean }> {
    const abierto = (await this.consultarAbierta.execute()) !== null;
    // `usaCaja` (03-11-2026): si el local abrió turno alguna vez. Vender
    // pregunta antes de cobrar con la caja cerrada solo donde se usa el cuadre.
    return { abierto, usaCaja: abierto || (await this.cierres.huboTurnoEnElLocal()) };
  }

  @Get('abierta')
  @ApiOperation({
    summary: 'El turno abierto del local, si lo hay (null si no). Con cuentaId, el de esa cuenta.',
  })
  @ApiQuery({
    name: 'cuentaId',
    required: false,
    description: 'Sin este parámetro devuelve el turno del local, sea de la caja que sea (C2).',
  })
  cajaAbierta(@Query('cuentaId') cuentaId?: string) {
    return this.consultarAbierta.execute(cuentaId || undefined);
  }

  @Get(':id/voucher')
  @ApiOperation({ summary: 'La foto del voucher de Transbank del cierre (JPEG). 404 si no hay.' })
  async fotoDelVoucher(@Param('id') id: string, @Res() res: Response) {
    const foto = await this.obtenerFoto.execute(id);
    if (foto === null) {
      throw new NotFoundException('Este cierre no tiene foto del voucher');
    }
    // Nunca por URL pública: pasa por el guard del módulo como todo lo demás.
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(foto);
  }

  @Put(':id/voucher')
  // Es el último paso del cierre: la pantalla sube la foto justo después de
  // cerrar, así que va con la misma excepción que cerrar (O2-RF4).
  @PermitidoSinPlan()
  @ApiOperation({ summary: 'Sube (o reemplaza) la foto del voucher de Transbank del cierre. JPEG de hasta 500 KB.' })
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', properties: { foto: { type: 'string', format: 'binary' } } } })
  // El tope de multer va holgado a propósito: el 413 con mensaje en español lo
  // da el caso de uso al comparar contra los 500 KB; multer solo frena abusos.
  @UseInterceptors(FileInterceptor('foto', { limits: { fileSize: FOTO_DE_VOUCHER_MAX_BYTES * 8, files: 1 } }))
  subirFotoDelVoucher(@Param('id') id: string, @UploadedFile() archivo?: { buffer: Buffer; size: number }) {
    return this.guardarFoto.execute({ cierreId: id, foto: archivo?.buffer ?? Buffer.alloc(0) });
  }

  /**
   * Con el turno ABIERTO, el detalle es lo que debería haber en tarjeta, cobro
   * por cobro: al que no es administrador no se le muestra hasta que cierre
   * (cuenta a ciegas, ver `caja-a-ciegas.ts`). Cerrado, lo ve como siempre.
   */
  @Get(':id')
  @ApiOperation({
    summary: 'El detalle de un cierre: cobros de tarjeta al lado del voucher, comparación y sugerencias (del turno abierto, solo un admin)',
  })
  async detalleDeCierre(@Param('id') id: string, @Req() req: { user?: { esAdmin?: boolean } }) {
    const detalle = await this.detalle.execute(id);
    if (!req.user?.esAdmin && detalle.cierre.estado === 'abierto') {
      throw new DetalleDelTurnoAbiertoException();
    }
    return detalle;
  }

  /**
   * Al que no es administrador se le contesta A CIEGAS: sin lo que debería
   * haber ni lo que lo compone (ver `caja-a-ciegas.ts`). Esconderlo solo en la
   * pantalla no alcanzaba: el número viajaba igual al navegador del cajero.
   */
  @Get(':id/arqueo')
  @ApiOperation({ summary: 'El arqueo en vivo de una caja abierta (a ciegas para quien no es administrador)' })
  async arqueo(@Param('id') id: string, @Req() req: { user?: { esAdmin?: boolean } }) {
    const arqueo = await this.consultarArqueo.execute(id);
    return req.user?.esAdmin ? arqueo : arqueoACiegas(arqueo);
  }

  @Post()
  @ApiOperation({ summary: 'Abre la caja del día para una cuenta, congelando el saldo de ese momento' })
  // Cerrar la caja NO va acá: lo anota el evento `caja.cerrada`, que trae el descuadre.
  @Auditar({
    que: 'caja.abierta',
    accion: 'estado',
    entidad: 'cierre-caja',
    objetoId: ({ respuesta }) => campo(respuesta, 'id') as string,
    detalle: ({ respuesta }) => {
      const ajuste = campo(respuesta, 'ajusteAlAbrir');
      const diferencia =
        typeof ajuste === 'number' && ajuste !== 0
          ? `: había ${pesos(Math.abs(ajuste))} ${ajuste < 0 ? 'menos' : 'más'} que lo anotado`
          : '';
      return `Abrió la caja con ${pesos(campo(respuesta, 'saldoAlAbrir'))}${diferencia}`;
    },
    datos: ({ body, respuesta }) => ({
      cuentaId: body.cuentaId,
      saldoAlAbrir: campo(respuesta, 'saldoAlAbrir'),
      ajusteAlAbrir: campo(respuesta, 'ajusteAlAbrir') ?? null,
    }),
  })
  abrirCaja(@Body() dto: AbrirCajaDto) {
    // `dto.fecha` se ignora a propósito: la hora de apertura la estampa el
    // servidor dentro de la transacción que congela el saldo (ver el DTO).
    return this.abrir.execute({ cuentaId: dto.cuentaId, contado: dto.contado ?? null });
  }

  @Post(':id/reabrir')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: CLAVES_DE_SUPERVISOR_POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Reabre un cierre con la clave de un admin y un motivo: el original queda reemplazado y nace uno nuevo abierto',
  })
  // Del cuerpo solo el motivo: ahí también viaja la clave del administrador.
  @Auditar({
    que: 'caja.reabierta',
    accion: 'estado',
    entidad: 'cierre-caja',
    objetoId: ({ params }) => params.id,
    detalle: ({ body }) => `Reabrió el cierre con clave de administrador: ${texto(body.motivo)}`,
    datos: ({ body, respuesta }) => ({ motivo: texto(body.motivo), nuevoCierreId: campo(respuesta, 'nuevoCierreId') }),
  })
  reabrirCierre(@Param('id') id: string, @Body() dto: ReabrirCierreDto) {
    return this.reabrir.execute({ cierreId: id, clave: dto.clave, motivo: dto.motivo });
  }

  @Patch(':id/cerrar')
  // El turno que quedó abierto se puede cerrar con el plan vencido: la plata
  // del cajón se cuenta igual, venda o no el negocio (O2-RF4, O2-CA2).
  @PermitidoSinPlan()
  @ApiOperation({ summary: 'Cierra la caja: el cajero manda lo contado y el resumen lo calcula el servidor' })
  // El cierre en sí lo anota el evento `caja.cerrada`. Esto es aparte, y solo
  // cuando un administrador cerró igual con ventas del turno sin cobro.
  @Auditar({
    que: 'caja.cerrada-con-ventas-sin-cobro',
    accion: 'estado',
    entidad: 'cierre-caja',
    si: ({ respuesta }) => campo(respuesta, 'cerradaConVentasSinCobro') != null,
    objetoId: ({ params }) => params.id,
    detalle: ({ respuesta }) => {
      const sinCobro = campo(respuesta, 'cerradaConVentasSinCobro');
      const cantidad = campo(sinCobro, 'cantidad');
      const ventas = cantidad === 1 ? 'una venta' : `${String(cantidad)} ventas`;
      return `Cerró la caja con ${ventas} del turno sin cobro, por ${pesos(campo(sinCobro, 'pendiente'))}`;
    },
    datos: ({ respuesta }) => {
      const sinCobro = campo(respuesta, 'cerradaConVentasSinCobro');
      return { cantidad: campo(sinCobro, 'cantidad'), pendiente: campo(sinCobro, 'pendiente') };
    },
  })
  cerrarCaja(@Param('id') id: string, @Body() dto: CerrarCajaDto, @Req() req: { user?: { esAdmin?: boolean } }) {
    // Reloj explícito acá, no en el caso de uso: el mismo criterio que la
    // apertura, donde la fecha la trae el borde.
    return this.cerrar.execute({
      cierreId: id,
      contado: dto.contado,
      billetaje: dto.billetaje,
      declarados: dto.declarados,
      dejaEnCajon: dto.dejaEnCajon,
      fecha: new Date(),
      cerrarConVentasSinCobro: dto.cerrarConVentasSinCobro,
      esAdmin: req.user?.esAdmin === true,
    });
  }
}
