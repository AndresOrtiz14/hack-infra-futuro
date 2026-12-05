import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { Auditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { campo, cantidad, pesos, texto } from '@modules/identidad/infrastructure/nest/auditoria/textos';
import { AutorizarDescuentoUseCase } from '../../application/mostrador/autorizar-descuento.use-case';
import { AutorizarInternoUseCase } from '../../application/mostrador/comprobante-interno';
import { DescartarVentaDeLaCajaUseCase } from '../../application/caja/descartar-venta-de-la-caja.use-case';
import {
  AutorizarDescuentoDto,
  AutorizarInternoDto,
  CuentaVaciadaDto,
  RenglonQuitadoDto,
  VentaDescartadaDto,
} from './dto/mostrador.dto';
import { PermitidoParaVender } from '@shared/infrastructure/nest/permitido-para-vender.decorator';
import { PermitidoSinPlan } from '@shared/infrastructure/nest/permitido-sin-plan.decorator';
import { tope } from '@shared/infrastructure/nest/topes-de-intentos';

/** Mismo tope que las otras claves de supervisor (`cobro.controller.ts`). */
const CLAVES_DE_SUPERVISOR_POR_MINUTO = tope(10);

/** "3 productos" / "1 producto". */
function productos(n: number): string {
  return n === 1 ? '1 producto' : `${n} productos`;
}

/**
 * El comienzo del detalle de lo que se autoriza con la clave de un
 * administrador. La fila queda a nombre de la sesión (el cajero que lo pidió),
 * como todo lo que anota `@Auditar`, así que el detalle nombra a quien escribió
 * la clave: "Ana autorizó con su clave ...". Sin su nombre, como antes.
 */
function conLaClaveDe(respuesta: unknown): string {
  const administrador = texto(campo(respuesta, 'administrador'));
  return administrador ? `${administrador} autorizó con su clave ` : 'Autorizó ';
}

/**
 * EL RASTRO DEL CAJERO EN EL MOSTRADOR.
 *
 * El carrito vive en la pantalla hasta que se cobra: vaciar una cuenta o quitar
 * un renglón no tocaba el servidor, y solo quedaba en la analítica. Así el
 * dueño que encontraba plata de más en el cajón (se cobró y no se registró) no
 * tenía dónde mirar. Ahora queda en la bitácora, con quién y en qué local.
 *
 * Estos endpoints no cambian nada del negocio: solo anotan. El texto lo arma el
 * servidor con los números que llegan; del cliente solo se toma el nombre del
 * producto, recortado.
 */
@ApiTags('ventas')
@RequiereModulo('ventas')
// Es vender: sigue andando con el plan en pausa (02-11-2026).
@PermitidoParaVender()
@Controller('mostrador')
export class MostradorController {
  constructor(
    private readonly autorizar: AutorizarDescuentoUseCase,
    private readonly autorizarSinBoleta: AutorizarInternoUseCase,
    private readonly descartar: DescartarVentaDeLaCajaUseCase,
  ) {}

  @Post('cuenta-vaciada')
  @HttpCode(204)
  @Auditar({
    que: 'mostrador.cuenta-vaciada',
    accion: 'eliminar',
    entidad: 'mostrador',
    detalle: ({ body }) => {
      const renglones = Array.isArray(body.renglones) ? body.renglones.length : 0;
      return `Vació una cuenta de ${productos(renglones)} por ${pesos(body.total)} sin cobrarla`;
    },
    datos: ({ body }) => ({
      total: body.total,
      renglones: (Array.isArray(body.renglones) ? body.renglones : []).slice(0, 50).map((r: Record<string, unknown>) => ({
        descripcion: texto(r.descripcion),
        cantidad: r.cantidad,
        total: r.total,
      })),
    }),
    claveUnica: ({ body }) => (texto(body.clave) ? `mostrador.cuenta-vaciada:${texto(body.clave)}` : null),
  })
  @ApiOperation({ summary: 'Anota en la bitácora una cuenta que se vació sin cobrar' })
  cuentaVaciada(@Body() _dto: CuentaVaciadaDto): void {
    // Solo se anota: lo hace @Auditar con la respuesta 2xx.
  }

  @Post('renglon-quitado')
  @HttpCode(204)
  @Auditar({
    que: 'mostrador.renglon-quitado',
    accion: 'eliminar',
    entidad: 'mostrador',
    detalle: ({ body }) =>
      `Quitó ${texto(body.descripcion) || 'un renglón'} (${cantidad(body.cantidad)}) por ${pesos(body.total)} de la cuenta`,
    datos: ({ body }) => ({ descripcion: texto(body.descripcion), cantidad: body.cantidad, total: body.total }),
    claveUnica: ({ body }) => (texto(body.clave) ? `mostrador.renglon-quitado:${texto(body.clave)}` : null),
  })
  @ApiOperation({ summary: 'Anota en la bitácora un renglón que se quitó de la cuenta' })
  renglonQuitado(@Body() _dto: RenglonQuitadoDto): void {
    // Solo se anota: lo hace @Auditar con la respuesta 2xx.
  }

  /**
   * Un descuento a mano sobre el tope del negocio. Solo con la clave de un
   * administrador; con otra, 409 y nada en la bitácora.
   */
  @Post('autorizar-descuento')
  @HttpCode(200)
  @Auditar({
    que: 'mostrador.descuento-autorizado',
    accion: 'editar',
    entidad: 'mostrador',
    // Quien escribió la clave, no el cajero de la sesión (flujos del 02-12-2026).
    detalle: ({ body, respuesta }) =>
      `${conLaClaveDe(respuesta)}un descuento de ${pesos(body.monto)} (${cantidad(body.porcentaje)}%) sobre ${texto(body.sobre) || 'la cuenta'}`,
    // NUNCA el cuerpo entero: ahí viene la clave del administrador.
    datos: ({ body }) => ({ porcentaje: body.porcentaje, monto: body.monto, sobre: texto(body.sobre) }),
  })
  @ApiOperation({ summary: 'Autoriza con la clave de un administrador un descuento a mano sobre el tope' })
  autorizarDescuento(@Body() dto: AutorizarDescuentoDto) {
    return this.autorizar.execute({ clave: dto.clave, porcentaje: dto.porcentaje, monto: dto.monto, sobre: dto.sobre });
  }

  /**
   * Vender sin boleta en un negocio que emite con el SII (ver
   * `comprobante-interno.ts`). Solo con la clave de un administrador; con otra,
   * 409 y nada en la bitácora.
   */
  @Post('autorizar-interno')
  @HttpCode(200)
  @Auditar({
    que: 'mostrador.interno-autorizado',
    accion: 'editar',
    entidad: 'mostrador',
    detalle: ({ respuesta }) => `${conLaClaveDe(respuesta)}vender sin boleta (comprobante interno)`,
    // NUNCA el cuerpo: ahí viene la clave del administrador.
    datos: ({ respuesta }) => ({ autorizacionId: campo(respuesta, 'autorizacionId') }),
  })
  @ApiOperation({ summary: 'Autoriza con la clave de un administrador una venta sin boleta' })
  autorizarInterno(@Body() dto: AutorizarInternoDto) {
    return this.autorizarSinBoleta.execute({ clave: dto.clave });
  }

  /**
   * DESCARTAR UNA VENTA DE LA CAJA INSTALADA QUE NO SUBIÓ (M18, 28-11-2026).
   * Solo con la clave de un administrador, con tope de intentos y en la
   * bitácora; con otra clave, 409 y nada anotado. Si la boleta ya salió con un
   * folio de la caja, el dueño recibe un aviso: ese folio no llega al SII.
   *
   * Pasa sin plan: no emite ni cobra nada, y sin esto la caja de un negocio en
   * modo consulta no podría limpiar su cola para cerrar.
   */
  @Post('venta-descartada')
  @HttpCode(200)
  @PermitidoSinPlan()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: CLAVES_DE_SUPERVISOR_POR_MINUTO, ttl: 60_000 } })
  @Auditar({
    que: 'caja.venta-descartada',
    accion: 'eliminar',
    entidad: 'venta',
    objetoId: ({ body }) => texto(body.claveIdempotencia) || null,
    detalle: ({ body, respuesta }) => {
      const folio = campo(respuesta, 'folio');
      const conFolio = typeof folio === 'number' ? `, con la boleta N° ${folio} ya impresa, que no llegó al SII` : '';
      return `Descartó una venta de la caja instalada por ${pesos(body.total)}${conFolio} (clave de administrador)`;
    },
    // NUNCA el cuerpo entero: ahí viene la clave del administrador.
    datos: ({ body }) => ({
      total: body.total,
      hechaEn: body.hechaEn,
      folio: body.folio ?? null,
      dispositivoId: texto(body.dispositivoId) || null,
      problema: texto(body.problema) || null,
    }),
    claveUnica: ({ body }) => `caja.venta-descartada:${texto(body.claveIdempotencia)}`,
  })
  @ApiOperation({ summary: 'Descarta con la clave de un administrador una venta de la caja instalada que no subió' })
  descartarVentaDeLaCaja(@Body() dto: VentaDescartadaDto) {
    return this.descartar.execute({
      clave: dto.clave,
      claveIdempotencia: dto.claveIdempotencia,
      total: dto.total,
      hechaEn: dto.hechaEn,
      folio: dto.folio,
      dispositivoId: dto.dispositivoId,
    });
  }
}
