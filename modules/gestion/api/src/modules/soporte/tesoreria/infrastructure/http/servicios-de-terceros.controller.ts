import { Body, Controller, Get, Optional, Param, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { tope } from '@shared/infrastructure/nest/topes-de-intentos';
import { Auditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { pesos, texto } from '@modules/identidad/infrastructure/nest/auditoria/textos';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { idDelIntento } from '@shared/infrastructure/id-del-intento';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import {
  CambiarEstadoServicioUseCase,
  CrearServicioDeTercerosUseCase,
  ListarServiciosDeTercerosUseCase,
  RegistrarOperacionDeServicioUseCase,
  ResumenDeServiciosUseCase,
  CorregirServicioUseCase,
  AnularOperacionDeServicioUseCase,
  SaldosConCompaniasUseCase,
  RegistrarPagoACompaniaUseCase,
} from '../../application/servicios/servicios-de-terceros.use-cases';
import {
  AnularOperacionDeServicioDto,
  CambiarEstadoServicioDto,
  CorregirServicioDeTercerosDto,
  CrearServicioDeTercerosDto,
  PagoACompaniaDto,
  RegistrarOperacionDeServicioDto,
} from './dto/servicio-de-terceros.dto';
import { PermitidoParaVender } from '@shared/infrastructure/nest/permitido-para-vender.decorator';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import {
  AlcanceDelNegocioPort,
  elNegocioUsaElModulo,
} from '@modules/identidad/application/ports/alcance-del-negocio.port';
import { ModuloApagadoException } from '@modules/identidad/identidad.exceptions';
import type { TokenAcceso } from '@modules/identidad/domain/value-objects/token-acceso.vo';

/** Igual que en la caja: el tope de verdad de la clave es por usuario, en identidad. */
const CLAVES_DE_ADMIN_POR_MINUTO = tope(10);

/**
 * Recargas, Bip! y pago de cuentas.
 *
 * Plata que pasa por la caja y NO es venta del negocio: lo que gana es la
 * comisión. Va por su propio camino justamente para que no entre al libro de
 * ventas ni le declare IVA al SII por plata que no es suya.
 */
@ApiTags('servicios')
@RequiereModulo('servicios_terceros')
@Controller('servicios-terceros')
export class ServiciosDeTercerosController {
  constructor(
    private readonly crear: CrearServicioDeTercerosUseCase,
    private readonly listar: ListarServiciosDeTercerosUseCase,
    private readonly cambiarEstado: CambiarEstadoServicioUseCase,
    private readonly registrar: RegistrarOperacionDeServicioUseCase,
    private readonly resumen: ResumenDeServiciosUseCase,
    private readonly corregir: CorregirServicioUseCase,
    private readonly anular: AnularOperacionDeServicioUseCase,
    private readonly saldos: SaldosConCompaniasUseCase,
    private readonly pagar: RegistrarPagoACompaniaUseCase,
    /** El plan y los módulos del negocio (ver `exigirQueElNegocioLoUse`). */
    @Optional() private readonly alcance?: AlcanceDelNegocioPort,
  ) {}

  /**
   * ANOTAR UNA RECARGA ES DE VENDER; ADMINISTRARLAS, NO (#36 de la lista del
   * 29-11). La lista de servicios y anotar la recarga entran también con el
   * permiso de Vender, así la cajera las anota sin recibir el resto: crear
   * servicios, cambiar comisiones y pagarle a la compañía siguen con el de
   * Recargas. Como entra con Vender, acá se mira lo que el candado no: que el
   * negocio tenga Recargas encendido.
   */
  private async exigirQueElNegocioLoUse(): Promise<void> {
    if (this.alcance === undefined) return;
    const alcance = await this.alcance.alcanceDe(TenantContext.currentTenantId());
    if (!elNegocioUsaElModulo(alcance, 'servicios_terceros')) {
      throw new ModuloApagadoException('servicios_terceros', 'Recargas y cuentas');
    }
  }

  /** Cuánto se le debe hoy a cada compañía: lo cobrado para ella menos lo ya pagado. */
  @Get('saldos')
  @ApiOperation({ summary: 'Lo que se le debe a cada compañía, acumulado, en el local' })
  saldosConCompanias() {
    return this.saldos.execute();
  }

  /** Anula una recarga mal anotada: clave de administrador, motivo y bitácora. */
  @PermitidoParaVender()
  @Post('operaciones/:operacionId/anulacion')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: CLAVES_DE_ADMIN_POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({ summary: 'Anula una operación mal anotada (clave de admin); la plata sale del cajón' })
  @Auditar({
    que: 'servicios.operacion-anulada',
    accion: 'otro',
    entidad: 'operacion-servicio',
    objetoId: ({ params }) => params.operacionId,
    detalle: ({ respuesta }) => {
      const r = respuesta as { servicio: string; recibido: number; motivo: string };
      return `Anuló ${r.servicio} por ${pesos(r.recibido)}: ${texto(r.motivo)}`;
    },
    datos: ({ respuesta }) => respuesta as Record<string, unknown>,
  })
  anularOperacion(@Param('operacionId') operacionId: string, @Body() dto: AnularOperacionDeServicioDto) {
    return this.anular.execute({ operacionId, motivo: dto.motivo, clave: dto.clave });
  }

  @Get()
  @RequiereModulo('servicios_terceros', 'ventas')
  @ApiOperation({ summary: 'Los servicios que el negocio atiende (recargas, cuentas). Entra también con Vender' })
  async listarServicios() {
    await this.exigirQueElNegocioLoUse();
    return this.listar.execute();
  }

  @Post()
  @ApiOperation({ summary: 'Da de alta un servicio con su comisión' })
  crearServicio(@Body() dto: CrearServicioDeTercerosDto) {
    return this.crear.execute(dto);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Corrige la comisión o el nombre de un servicio (lo ya registrado no cambia)' })
  @Auditar({
    que: 'servicios.comision',
    accion: 'otro',
    entidad: 'servicio',
    objetoId: ({ params }) => params.id,
    detalle: ({ body }) =>
      `Cambió la comisión a ${body.tipoComision === 'fijo' ? pesos(body.valor) : `${Number(body.valor)}%`}`,
    datos: ({ body }) => ({ nombre: body.nombre, tipoComision: body.tipoComision, valor: body.valor }),
  })
  corregirServicio(@Param('id') id: string, @Body() dto: CorregirServicioDeTercerosDto) {
    return this.corregir.execute({ id, ...dto });
  }

  /**
   * "Le pagué a la compañía": la plata sale de la cuenta y baja lo que se le
   * debe. Pagar más de lo que se debe pide la clave de un administrador (P9),
   * con el mismo tope de intentos que las otras claves.
   */
  @Post(':id/pagos')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: CLAVES_DE_ADMIN_POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({ summary: 'Anota un pago a la compañía del servicio (sobre lo adeudado, con clave de admin)' })
  @Auditar({
    que: 'servicios.pago-a-compania',
    accion: 'otro',
    entidad: 'servicio',
    objetoId: ({ params }) => params.id,
    detalle: ({ respuesta, body }) => {
      const r = respuesta as { servicio: string; monto: number; sobreLoAdeudado?: boolean };
      const sobre = r.sobreLoAdeudado
        ? `, más de lo que se le debía (clave de administrador${body.motivo ? `: ${texto(body.motivo)}` : ''})`
        : '';
      return `Le pagó ${pesos(r.monto)} a ${r.servicio}${sobre}`;
    },
    claveUnica: ({ params, body }) =>
      body.claveIdempotencia ? `servicios.pago:${params.id}:${texto(body.claveIdempotencia)}` : null,
  })
  pagarACompania(@Param('id') id: string, @Body() dto: PagoACompaniaDto) {
    const { claveIdempotencia, motivo: _motivo, ...datos } = dto;
    return this.pagar.execute({
      servicioId: id,
      ...datos,
      id: claveIdempotencia ? idDelIntento('rendicion', claveIdempotencia) : undefined,
    });
  }

  @Patch(':id/estado')
  @ApiOperation({ summary: 'Prende o apaga un servicio' })
  cambiarEstadoServicio(@Param('id') id: string, @Body() dto: CambiarEstadoServicioDto) {
    return this.cambiarEstado.execute({ id, activo: dto.activo });
  }

  /**
   * CUÁNTO GANÉ Y CUÁNTO TENGO QUE RENDIR.
   *
   * Va antes de `:id` por el orden de resolución de Nest.
   */
  @Get('resumen')
  @ApiOperation({ summary: 'Lo que pasó por la caja, lo que ganaste y lo que hay que rendir' })
  @ApiQuery({ name: 'desde', description: 'ISO 8601' })
  @ApiQuery({ name: 'hasta', description: 'ISO 8601' })
  resumenDelPeriodo(@Query('desde') desdeIso: string, @Query('hasta') hastaIso: string) {
    const desde = new Date(desdeIso);
    const hasta = new Date(hastaIso);
    // Un rango inválido responde vacío en vez de reventar, igual que en merma
    // y en Reportes.
    if (Number.isNaN(desde.getTime()) || Number.isNaN(hasta.getTime()) || desde > hasta) {
      return { recibido: 0, comision: 0, aRendir: 0, detalle: [] };
    }
    return this.resumen.execute({ desde, hasta });
  }

  @PermitidoParaVender()
  @Post(':id/operaciones')
  @RequiereModulo('servicios_terceros', 'ventas')
  @ApiOperation({ summary: 'Registra una recarga o un pago de cuenta. Entra también con Vender' })
  async registrarOperacion(
    @Param('id') servicioId: string,
    @Body() dto: RegistrarOperacionDeServicioDto,
    @Req() req: { user?: TokenAcceso },
  ) {
    await this.exigirQueElNegocioLoUse();
    const { claveIdempotencia, comision, ...datos } = dto;
    // Con la clave del intento, el reintento por señal cortada es la misma recarga.
    return this.registrar.execute({
      servicioId,
      ...datos,
      comision: poneLaComision(req.user) ? comision : undefined,
      id: idDelIntento('servicio', claveIdempotencia),
    });
  }
}

/**
 * ¿Puede ponerle a mano la comisión a una recarga? Solo quien administra las
 * recargas: el administrador o quien tiene el permiso de Recargas. La cajera
 * entra con el de Vender, y si manda `comision` se usa la del servicio: si no,
 * una recarga de $10.000 podía anotarse con $10.000 de comisión (hallazgo 2.3
 * del ciclo del 01-12).
 */
export function poneLaComision(usuario: { esAdmin: boolean; modulos: string[] } | undefined): boolean {
  if (usuario === undefined) return false;
  return usuario.esAdmin || usuario.modulos.includes('servicios_terceros');
}
