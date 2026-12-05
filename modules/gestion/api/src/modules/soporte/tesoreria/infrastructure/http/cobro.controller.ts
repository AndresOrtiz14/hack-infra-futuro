import { Body, Controller, Get, NotFoundException, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { tope } from '@shared/infrastructure/nest/topes-de-intentos';
import { Auditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { campo, pesos, texto } from '@modules/identidad/infrastructure/nest/auditoria/textos';
import { ConfirmacionDeIdentidadPort } from '../../application/ports/confirmacion-de-identidad.port';
import { ClaveIncorrectaException } from '../../tesoreria.exceptions';
import { AnularCobroDto } from './dto/anular-cobro.dto';
import { RegistrarCobroUseCase } from '../../application/cobro/registrar-cobro.use-case';
import { AnularCobroUseCase } from '../../application/cobro/anular-cobro.use-case';
import { ConsultarCobroUseCase } from '../../application/cobro/consultar-cobro.use-case';
import { RegistrarCobroDto } from './dto/registrar-cobro.dto';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { PermitidoParaVender } from '@shared/infrastructure/nest/permitido-para-vender.decorator';

/** Mismo tope que las otras claves de supervisor de tesorería (`cuenta.controller.ts`). */
const CLAVES_DE_SUPERVISOR_POR_MINUTO = tope(10);

/**
 * Endpoints de los cobros del tenant activo (lo resuelve el AuthContextMiddleware).
 * El controller solo traduce HTTP ↔ caso de uso.
 */
@ApiTags('tesoreria')
@RequiereModulo('tesoreria', 'ventas')
// Es vender: sigue andando con el plan en pausa (02-11-2026).
@PermitidoParaVender()
@Controller('cobros')
export class CobroController {
  constructor(
    private readonly registrar: RegistrarCobroUseCase,
    private readonly anular: AnularCobroUseCase,
    private readonly consultar: ConsultarCobroUseCase,
    private readonly identidad: ConfirmacionDeIdentidadPort,
  ) {}

  @Get(':id')
  @ApiOperation({ summary: 'Consulta un cobro por id' })
  consultarCobro(@Param('id') id: string) {
    return this.consultar.execute({ id });
  }

  @Post()
  @ApiOperation({ summary: 'Registra un cobro imputado a una o más ventas y lo marca pagado' })
  registrarCobro(@Body() dto: RegistrarCobroDto) {
    return this.registrar.execute({ ...dto });
  }

  /**
   * ANULAR UN COBRO PIDE LA CLAVE DE UN ADMINISTRADOR (12-11-2026).
   *
   * Anular baja lo que el cierre espera en la caja. Con solo el permiso de
   * Vender, el cajero cobraba $20.000 en efectivo, anulaba el cobro, se
   * llevaba los billetes y el cierre cuadraba igual (auditoría del front, C2).
   * Anular un pago de fiado o reabrir un cierre ya pedían la clave: esto
   * quedaba fuera. El cobro se busca primero, para que un id inventado no
   * sirva para adivinar claves, y queda en la bitácora con su monto.
   */
  @Patch(':id/anular')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: CLAVES_DE_SUPERVISOR_POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({ summary: 'Anula un cobro pagado. Pide la clave de un admin' })
  @Auditar({
    que: 'cobro.anulado',
    accion: 'anular',
    entidad: 'cobro',
    objetoId: ({ params }) => params.id,
    detalle: ({ respuesta }) =>
      `Anuló un cobro de ${pesos(campo(respuesta, 'total'))} en ${texto(campo(respuesta, 'medioPago')) || 'algún medio'} (clave de administrador)`,
    datos: ({ respuesta }) => ({ total: campo(respuesta, 'total'), medioPago: campo(respuesta, 'medioPago') }),
    claveUnica: ({ params }) => `cobro.anulado:${params.id}`,
  })
  async anularCobro(@Param('id') id: string, @Body() dto: AnularCobroDto) {
    const cobro = await this.consultar.execute({ id });
    if (cobro == null) {
      throw new NotFoundException('No encontramos ese cobro.');
    }
    if (!dto.clave || !(await this.identidad.confirmar(dto.clave))) {
      throw new ClaveIncorrectaException();
    }
    await this.anular.execute({ cobroId: id });
    return { id: cobro.id, total: cobro.total, medioPago: cobro.medioPago };
  }
}
