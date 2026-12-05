import { Body, Controller, Headers, HttpCode, Post, Put, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import { ModuloLibre } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { PermitidoSinPlan } from '@shared/infrastructure/nest/permitido-sin-plan.decorator';
import { IniciarPagoConTarjetaUseCase } from '../../application/iniciar-pago-con-tarjeta.use-case';
import { CambiarTarjetaUseCase } from '../../application/cambiar-tarjeta.use-case';
import { CancelarSuscripcionUseCase } from '../../application/cancelar-suscripcion.use-case';
import {
  CambiarAdicionalesOutput,
  CambiarAdicionalesUseCase,
} from '../../application/cambiar-adicionales.use-case';
import { VistaDeSuscripcion } from '../../application/vista-de-suscripcion';
import { EnlacesDeCobro } from '../configuracion/configuracion-de-pasarela';
import { CambiarAdicionalesDto } from './dto/cambiar-adicionales.dto';
import { PagarConTarjetaDto } from './dto/pagar-con-tarjeta.dto';
import { Auditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';

/**
 * PAGAR EL PLAN CON TARJETA, desde la pestaña Plan (O3-RF4, RF8 y RF9).
 *
 * Todo sobre el negocio de la sesión, nunca sobre un id de la ruta, y solo
 * administradores: es la tarjeta del negocio y es plata. No se gatea por módulo
 * a propósito (`@ModuloLibre`): lo que protege estas rutas es el `AdminGuard`.
 *
 * `@PermitidoSinPlan`: el negocio que quedó en modo consulta es justamente el
 * que tiene que poder pagar (O2-RF4). Si esto le respondiera 402, la única
 * salida del modo consulta estaría cerrada.
 */
@ApiTags('suscripcion')
@Controller('suscripcion')
@ModuloLibre()
@PermitidoSinPlan()
@UseGuards(AdminGuard)
export class SuscripcionController {
  constructor(
    private readonly iniciar: IniciarPagoConTarjetaUseCase,
    private readonly cambiarTarjetaUseCase: CambiarTarjetaUseCase,
    private readonly cancelarUseCase: CancelarSuscripcionUseCase,
    private readonly cambiarAdicionalesUseCase: CambiarAdicionalesUseCase,
    private readonly enlaces: EnlacesDeCobro,
  ) {}

  @Post('tarjeta')
  @HttpCode(200)
  @ApiOperation({ summary: 'Pide pagar el plan con tarjeta: devuelve la dirección donde se inscribe la tarjeta' })
  pagarConTarjeta(
    @Body() dto: PagarConTarjetaDto,
    @Headers('origin') origin?: string,
    @Headers('referer') referer?: string,
  ): Promise<{ url: string }> {
    return this.iniciar.execute({
      negocioId: TenantContext.currentTenantId(),
      plan: dto.plan,
      periodicidad: dto.periodicidad,
      // Solo un origen de la lista: uno cualquiera sería una redirección abierta.
      origenDeVuelta: this.enlaces.origenDeVuelta(origin, referer),
    });
  }

  @Post('cambiar-tarjeta')
  @HttpCode(200)
  @ApiOperation({ summary: 'Inscribe otra tarjeta para la suscripción que ya existe' })
  cambiarTarjeta(@Headers('origin') origin?: string, @Headers('referer') referer?: string): Promise<{ url: string }> {
    return this.cambiarTarjetaUseCase.execute({
      negocioId: TenantContext.currentTenantId(),
      origenDeVuelta: this.enlaces.origenDeVuelta(origin, referer),
    });
  }

  @Put('adicionales')
  @HttpCode(200)
  // Es plata y es de quién se quedó con cuánto: queda en la bitácora.
  @Auditar({
    que: 'plan.adicionales',
    accion: 'cobro',
    entidad: 'plan',
    detalle: () => 'Cambió los adicionales del plan',
    datos: ({ body, respuesta }) => ({
      sucursales: body.sucursales,
      usuarios: body.usuarios,
      packs: body.packs,
      cobradoAhora: (respuesta as CambiarAdicionalesOutput).cobradoAhora,
    }),
  })
  @ApiOperation({ summary: 'Deja el plan con estos adicionales: si sube se cobra lo proporcional; si baja, dura hasta el fin de lo pagado' })
  cambiarAdicionales(@Body() dto: CambiarAdicionalesDto): Promise<CambiarAdicionalesOutput> {
    return this.cambiarAdicionalesUseCase.execute({
      negocioId: TenantContext.currentTenantId(),
      adicionales: { sucursales: dto.sucursales, usuarios: dto.usuarios, packs: dto.packs },
    });
  }

  @Post('cancelar')
  @HttpCode(200)
  // Cancelar el plan deja al negocio sin poder vender al terminar el período:
  // queda en la bitácora quién lo hizo (19-10-2026).
  @Auditar({
    que: 'plan.cancelado',
    accion: 'estado',
    entidad: 'plan',
    detalle: () => 'Canceló la suscripción del plan: sigue andando hasta el fin de lo pagado',
  })
  @ApiOperation({ summary: 'Cancela la suscripción al final del período pagado' })
  cancelar(): Promise<VistaDeSuscripcion> {
    return this.cancelarUseCase.execute({ negocioId: TenantContext.currentTenantId() });
  }
}
