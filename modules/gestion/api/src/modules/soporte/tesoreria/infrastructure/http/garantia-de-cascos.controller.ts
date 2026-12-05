import { Body, Controller, Optional, Param, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { Auditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { campo, pesos, texto } from '@modules/identidad/infrastructure/nest/auditoria/textos';
import {
  AlcanceDelNegocioPort,
  elNegocioUsaElModulo,
} from '@modules/identidad/application/ports/alcance-del-negocio.port';
import { ModuloApagadoException } from '@modules/identidad/identidad.exceptions';
import { DevolverGarantiaDeCascosUseCase } from '../../application/cuenta/devolver-garantia-de-cascos.use-case';
import { DevolverGarantiaDeCascosDto } from './dto/devolver-garantia-de-cascos.dto';

/**
 * "DEVOLVER CASCOS" EN CAJA (#31 de la lista del 29-11): el cliente trae los
 * cascos y no compra nada, y se le paga la garantía desde el cajón. Queda como
 * devolución de garantía, no como un retiro suelto, y en la bitácora.
 *
 * Solo con Envases encendido: el módulo no se otorga por persona (es del
 * negocio), así que se mira acá y no en `@RequiereModulo`.
 */
@ApiTags('tesoreria')
@RequiereModulo('tesoreria')
@Controller('cuentas')
export class GarantiaDeCascosController {
  constructor(
    private readonly devolver: DevolverGarantiaDeCascosUseCase,
    @Optional() private readonly alcance?: AlcanceDelNegocioPort,
  ) {}

  @Post(':id/devoluciones-de-garantia')
  @ApiOperation({ summary: 'Devuelve desde el cajón la garantía de los cascos que trajo un cliente sin comprar' })
  @Auditar({
    que: 'caja.garantia-devuelta',
    accion: 'otro',
    entidad: 'cuenta',
    objetoId: ({ params }) => params.id,
    detalle: ({ respuesta }) => `${texto(campo(respuesta, 'concepto'))}: salieron ${pesos(campo(respuesta, 'monto'))} del cajón`,
    datos: ({ body, respuesta }) => ({ productoId: texto(body.productoId), cantidad: body.cantidad, monto: campo(respuesta, 'monto') }),
    claveUnica: ({ params, body }) =>
      body.claveDeDevolucion ? `caja.garantia-devuelta:${params.id}:${texto(body.claveDeDevolucion)}` : null,
  })
  async devolverGarantia(
    @Param('id') id: string,
    @Body() dto: DevolverGarantiaDeCascosDto,
    @Req() req: { user?: { esAdmin: boolean } },
  ) {
    if (this.alcance !== undefined) {
      const alcance = await this.alcance.alcanceDe(TenantContext.currentTenantId());
      if (!elNegocioUsaElModulo(alcance, 'envases_retornables')) {
        throw new ModuloApagadoException('envases_retornables', 'Envases retornables');
      }
    }
    const esAdmin = req.user?.esAdmin === true;
    const r = await this.devolver.execute({ cuentaId: id, ...dto, aCiegas: !esAdmin });
    // El cajero cuenta a ciegas: no se le dice cuánto quedó en el cajón.
    return esAdmin ? r : { monto: r.monto, concepto: r.concepto };
  }
}
