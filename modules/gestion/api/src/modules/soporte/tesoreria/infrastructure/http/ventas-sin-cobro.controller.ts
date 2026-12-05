import { Body, Controller, Get, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { tope } from '@shared/infrastructure/nest/topes-de-intentos';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { PermitidoParaVender } from '@shared/infrastructure/nest/permitido-para-vender.decorator';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { Auditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { campo, pesos, texto } from '@modules/identidad/infrastructure/nest/auditoria/textos';
import { VentasSinCobroPort } from '../../application/ports/ventas-sin-cobro.port';
import { ConfirmacionDeIdentidadPort } from '../../application/ports/confirmacion-de-identidad.port';
import { CobrarVentaSinCobroUseCase } from '../../application/cobro/cobrar-venta-sin-cobro.use-case';
import { DejarCobradaEnSuDiaUseCase } from '../../application/cobro/dejar-cobrada-en-su-dia.use-case';
import { ClaveIncorrectaException, VentaSinCobroNoEncontradaException } from '../../tesoreria.exceptions';
import { AnularVentaSinCobroDto, CobrarVentaSinCobroDto } from './dto/ventas-sin-cobro.dto';

/** Mismo tope que las otras claves de supervisor de tesorería (`cobro.controller.ts`). */
const CLAVES_DE_SUPERVISOR_POR_MINUTO = tope(10);

/**
 * LA BANDEJA DE LAS VENTAS AL CONTADO EMITIDAS SIN COBRO (28-11-2026).
 *
 * Antes solo las conocía el navegador que vendió, y se podían borrar sin
 * rastro. Ahora las lista el servidor (del local de la sesión) y cada una sale
 * de la bandeja de una de tres maneras, y las tres quedan anotadas:
 *  - se cobra ahora, con un medio: es un cobro de verdad y el cierre espera
 *    esa plata;
 *  - un administrador deja constancia, con su clave y un motivo, de que no se
 *    cobró y se anula con nota de crédito. Sale del todo cuando la nota se
 *    emite;
 *  - la de un turno ya cerrado, un administrador la deja como cobrada en su
 *    día, con su clave y un motivo: queda saldada en la cuenta del cliente sin
 *    meter plata a la caja de hoy (29-11-2026).
 */
@ApiTags('tesoreria')
@RequiereModulo('tesoreria', 'ventas')
// Es cobrar: sigue andando con el plan en pausa (02-11-2026).
@PermitidoParaVender()
@Controller('ventas-sin-cobro')
export class VentasSinCobroController {
  constructor(
    private readonly ventas: VentasSinCobroPort,
    private readonly cobrar: CobrarVentaSinCobroUseCase,
    private readonly identidad: ConfirmacionDeIdentidadPort,
    private readonly enSuDia: DejarCobradaEnSuDiaUseCase,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Las ventas al contado emitidas cuyo cobro no entró, del local de la sesión' })
  listar() {
    return this.ventas.listar();
  }

  @Post(':ventaId/cobro')
  @ApiOperation({ summary: 'Cobra ahora lo que le falta a una venta que quedó sin cobro' })
  @Auditar({
    que: 'venta-sin-cobro.cobrada',
    accion: 'crear',
    entidad: 'venta',
    objetoId: ({ params }) => params.ventaId,
    detalle: ({ respuesta }) =>
      `Cobró ${pesos(campo(respuesta, 'total'))} en ${texto(campo(respuesta, 'medioPago'))} de una venta que había quedado sin cobro`,
    datos: ({ respuesta }) => ({ total: campo(respuesta, 'total'), medioPago: campo(respuesta, 'medioPago') }),
    claveUnica: ({ body }) => (texto(body.claveIdempotencia) ? `venta-sin-cobro.cobrada:${texto(body.claveIdempotencia)}` : null),
  })
  cobrarVenta(@Param('ventaId') ventaId: string, @Body() dto: CobrarVentaSinCobroDto) {
    // La plata entra a la caja de UN local: desde "Todos los locales" no se cobra.
    SucursalContext.paraEscribir('cobrar una venta que quedó sin cobro');
    return this.cobrar.execute({ ventaId, medioPago: dto.medioPago, claveIdempotencia: dto.claveIdempotencia });
  }

  /**
   * NO SE COBRÓ: SE ANULA CON NOTA DE CRÉDITO. Pide la clave de un
   * administrador, como anular un cobro: sin ella, el cajero que se quedó con
   * los billetes sacaba la venta de la bandeja y el cierre cuadraba igual. La
   * constancia es la fila de la bitácora (`claveUnica`: una por venta).
   */
  @Post(':ventaId/anulacion')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: CLAVES_DE_SUPERVISOR_POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({ summary: 'Deja constancia de que la venta no se cobró y se anula con nota de crédito. Pide la clave de un admin' })
  @Auditar({
    // La misma clave que lee `VentasSinCobroQuery` (QUE_SE_ANULA): es la constancia.
    que: 'venta-sin-cobro.se-anula',
    accion: 'anular',
    entidad: 'venta',
    objetoId: ({ params }) => params.ventaId,
    detalle: ({ respuesta }) =>
      `Dejó para anular con nota de crédito una venta de ${pesos(campo(respuesta, 'pendiente'))} que no se cobró: ${texto(campo(respuesta, 'motivo'))} (clave de administrador)`,
    // NUNCA el cuerpo entero: ahí viene la clave del administrador.
    datos: ({ respuesta }) => ({ pendiente: campo(respuesta, 'pendiente'), motivo: campo(respuesta, 'motivo') }),
    claveUnica: ({ params }) => `venta-sin-cobro.se-anula:${params.ventaId}`,
  })
  async anularVenta(@Param('ventaId') ventaId: string, @Body() dto: AnularVentaSinCobroDto) {
    // La venta se busca primero, para que un id inventado no sirva para adivinar claves.
    const venta = await this.ventas.buscar(ventaId);
    if (venta === null) {
      throw new VentaSinCobroNoEncontradaException();
    }
    if (!dto.clave || !(await this.identidad.confirmar(dto.clave))) {
      throw new ClaveIncorrectaException();
    }
    return { ventaId, pendiente: venta.pendiente, motivo: texto(dto.motivo) };
  }

  /**
   * SE COBRÓ EN SU DÍA (29-11-2026). La venta de un turno ya cerrado cuyo
   * cobro no quedó registrado: si la plata entró ese día, ya se contó en ese
   * cierre. Queda saldada en la cuenta corriente de su cliente, sin entrar a la
   * caja de hoy ni tocar ningún cierre. Como no entra plata, pide la clave de
   * un administrador y un motivo, con el mismo tope que `/anulacion`, y queda
   * en la bitácora (una vez por venta).
   */
  @Post(':ventaId/cobrada-en-su-dia')
  @HttpCode(200)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: CLAVES_DE_SUPERVISOR_POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Deja saldada en la cuenta del cliente una venta de un turno cerrado que se cobró en su día, sin entrar a la caja de hoy. Pide la clave de un admin',
  })
  @Auditar({
    que: 'venta-sin-cobro.cobrada-en-su-dia',
    accion: 'otro',
    entidad: 'venta',
    objetoId: ({ params }) => params.ventaId,
    detalle: ({ respuesta }) =>
      `Dejó como cobrada en su día una venta de ${pesos(campo(respuesta, 'pendiente'))}, sin entrar dinero a la caja de hoy: ${texto(campo(respuesta, 'motivo'))} (clave de administrador)`,
    // NUNCA el cuerpo entero: ahí viene la clave del administrador.
    datos: ({ respuesta }) => ({ pendiente: campo(respuesta, 'pendiente'), motivo: campo(respuesta, 'motivo') }),
    claveUnica: ({ params }) => `venta-sin-cobro.cobrada-en-su-dia:${params.ventaId}`,
  })
  cobradaEnSuDia(@Param('ventaId') ventaId: string, @Body() dto: AnularVentaSinCobroDto) {
    return this.enSuDia.execute({ ventaId, clave: dto.clave, motivo: dto.motivo });
  }
}
