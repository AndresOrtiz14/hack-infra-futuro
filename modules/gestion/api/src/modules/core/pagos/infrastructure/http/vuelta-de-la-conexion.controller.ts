import { BadRequestException, Controller, Get, Param, Query, Redirect } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '@shared/infrastructure/nest/public.decorator';
import { CONSULTAS_PUBLICAS_POR_MINUTO, TopePorIp } from '@shared/infrastructure/nest/tope-por-ip';
import { ModuloLibre } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { VolverDeLaAutorizacionUseCase } from '../../application/conexiones/volver-de-la-autorizacion.use-case';
import { EnlacesDeConexion } from '../conexiones/enlaces-de-conexion';

/** Un parámetro de la query como texto, o null (repetido o ausente no cuenta). */
function texto(valor: unknown): string | null {
  return typeof valor === 'string' ? valor : null;
}

/**
 * LA VUELTA DEL PROVEEDOR DESPUÉS DE AUTORIZAR. Pública: el navegador vuelve de
 * Mercado Pago sin la sesión de HiGestio.
 *
 * Que sea pública no abre nada: el negocio y el origen salen del `state`
 * firmado. Si el `state` no cuadra, NO se redirige a ninguna parte: se contesta
 * 400, porque redirigir a lo que diga un `state` adulterado es exactamente lo
 * que busca quien lo adulteró.
 */
@ApiTags('pagos')
@Controller('pagos-pos/conexiones')
export class VueltaDeLaConexionController {
  constructor(
    private readonly volver: VolverDeLaAutorizacionUseCase,
    private readonly enlaces: EnlacesDeConexion,
  ) {}

  @Get(':proveedor/vuelta')
  @Public()
  @ModuloLibre()
  @TopePorIp(CONSULTAS_PUBLICAS_POR_MINUTO)
  @Redirect(undefined, 303)
  @ApiOperation({ summary: 'Vuelta de OAuth: guarda la conexión y redirige a la pestaña Máquinas' })
  async vuelta(
    @Param('proveedor') proveedor: string,
    @Query() query: Record<string, unknown>,
  ): Promise<{ url: string; statusCode: number }> {
    const resultado = await this.volver.execute({
      proveedor,
      codigo: texto(query['code']),
      estado: texto(query['state']),
      error: texto(query['error']),
    });
    if (resultado.tipo === 'rechazada') {
      throw new BadRequestException({
        statusCode: 400,
        code: 'AUTORIZACION_INVALIDA',
        message: 'Este enlace de vuelta no es válido. Entra a HiGestio y vuelve a conectar la cuenta desde Configuración, en Máquinas.',
      });
    }
    return { url: this.enlaces.pestanaMaquinas(resultado.origen, resultado.resultado), statusCode: 303 };
  }
}
