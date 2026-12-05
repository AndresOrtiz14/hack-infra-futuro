import { Body, Controller, Headers, HttpCode, Post, Query, UnauthorizedException } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '@shared/infrastructure/nest/public.decorator';
import { AVISOS_DE_PASARELA_POR_MINUTO, TopePorIp } from '@shared/infrastructure/nest/tope-por-ip';
import { ModuloLibre } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { SincronizarIntentoUseCase } from '../../application/cobros/sincronizar-intento.use-case';
import { FirmaDeAvisosDeMercadoPago } from '../mercadopago/firma-de-avisos';

/** Un valor de la query o de una cabecera como texto, o `undefined`. */
function texto(valor: unknown): string | undefined {
  return typeof valor === 'string' ? valor : undefined;
}

/**
 * LOS AVISOS DE MERCADO PAGO (§13.3): la fuente de verdad del cobro con Point, con
 * la consulta como respaldo (NF-4).
 *
 * Público, porque Mercado Pago no trae sesión; lo que lo protege es la firma.
 * Con firma mala, 401 y no se toca nada. Con firma buena, se sincronizan los
 * cobros de esa orden (en el negocio que sea): el aviso solo dice "pregúntale",
 * el estado real lo contesta Mercado Pago.
 *
 * Se responde 200 aunque la orden no sea de ningún cobro: si no, Mercado Pago la
 * reintenta cada 15 minutos para siempre.
 */
@ApiTags('pagos')
@Controller('pagos-pos/avisos')
export class AvisosDeMercadoPagoController {
  constructor(
    private readonly firma: FirmaDeAvisosDeMercadoPago,
    private readonly sincronizar: SincronizarIntentoUseCase,
  ) {}

  @Post('mercadopago')
  @Public()
  @ModuloLibre()
  // Holgado: Mercado Pago reintenta en ráfagas al recuperarse de una caída.
  @TopePorIp(AVISOS_DE_PASARELA_POR_MINUTO)
  @HttpCode(200)
  @ApiOperation({ summary: 'Aviso de Mercado Pago (webhook de órdenes), con firma verificada' })
  async aviso(
    @Query() query: Record<string, unknown>,
    @Headers('x-signature') firma: string | undefined,
    @Headers('x-request-id') requestId: string | undefined,
    @Body() cuerpo: { type?: unknown; data?: { id?: unknown } } | undefined,
  ): Promise<{ recibido: true; cobros: number }> {
    const dataId = texto(query['data.id']) ?? texto(cuerpo?.data?.id);
    if (!this.firma.esValida({ firma, requestId, dataId })) {
      throw new UnauthorizedException({
        statusCode: 401,
        code: 'FIRMA_DEL_AVISO_INVALIDA',
        message: 'El aviso no viene firmado por Mercado Pago.',
      });
    }

    const tipo = texto(query['type']) ?? texto(cuerpo?.type);
    if (tipo !== 'order' || dataId === undefined || dataId === '') {
      return { recibido: true, cobros: 0 };
    }
    const { intentos } = await this.sincronizar.porReferencia({ referenciaProveedor: dataId });
    return { recibido: true, cobros: intentos };
  }
}
