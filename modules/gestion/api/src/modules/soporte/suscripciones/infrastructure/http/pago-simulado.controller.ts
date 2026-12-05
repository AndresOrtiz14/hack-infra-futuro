import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '@shared/infrastructure/nest/public.decorator';
import { CONSULTAS_PUBLICAS_POR_MINUTO, TopePorIp } from '@shared/infrastructure/nest/tope-por-ip';
import { VolverDeLaInscripcionUseCase } from '../../application/volver-de-la-inscripcion.use-case';
import { ConfirmarPagoNotificadoUseCase } from '../../application/confirmar-pago-notificado.use-case';
import { SuscripcionNoEncontradaException } from '../../suscripciones.exceptions';
import { EnlacesDeCobro } from '../configuracion/configuracion-de-pasarela';
import { PasarelaSimuladaAdapter } from '../simulada/pasarela-simulada.adapter';
import { TokenDeLaPasarelaDto } from './dto/token-de-la-pasarela.dto';

/**
 * LOS BOTONES DE LA PÁGINA SIMULADA (O3-RF12).
 *
 * SOLO EXISTEN CON `PASARELA_MODO=simulada`: el módulo no registra este
 * controller en ningún otro modo, así que en producción estas rutas dan 404. Y
 * la simulada no arranca en producción (`exigirConfiguracionDePasarela`): son
 * públicas y activan un plan sin cobrar.
 *
 * Hacen lo que haría Flow: marcar la tarjeta como inscrita, devolver al
 * navegador por la vuelta de siempre, y avisar los pagos que cobró. Por eso el
 * recorrido entero pasa por los mismos casos de uso que con Flow. Contestan la
 * dirección a la que el front manda al navegador (la pestaña Plan).
 */
@ApiTags('suscripcion')
@Controller('suscripcion/simulada')
export class PagoSimuladoController {
  constructor(
    private readonly simulada: PasarelaSimuladaAdapter,
    private readonly volver: VolverDeLaInscripcionUseCase,
    private readonly confirmar: ConfirmarPagoNotificadoUseCase,
    private readonly enlaces: EnlacesDeCobro,
  ) {}

  @Post('aprobar')
  @Public()
  @TopePorIp(CONSULTAS_PUBLICAS_POR_MINUTO)
  @HttpCode(200)
  @ApiOperation({ summary: 'Solo con la pasarela simulada: la tarjeta se inscribe y el cobro sale' })
  aprobar(@Body() dto: TokenDeLaPasarelaDto): Promise<{ url: string }> {
    return this.resolver(dto.token, 'aprobar');
  }

  @Post('rechazar')
  @Public()
  @TopePorIp(CONSULTAS_PUBLICAS_POR_MINUTO)
  @HttpCode(200)
  @ApiOperation({ summary: 'Solo con la pasarela simulada: la tarjeta se inscribe y el cobro rebota' })
  rechazar(@Body() dto: TokenDeLaPasarelaDto): Promise<{ url: string }> {
    return this.resolver(dto.token, 'rechazar');
  }

  private async resolver(token: string, decision: 'aprobar' | 'rechazar'): Promise<{ url: string }> {
    const inscripcion = this.simulada.resolverInscripcion(token, decision);
    if (inscripcion === null) {
      throw new SuscripcionNoEncontradaException();
    }
    const { resultado, subdominio, origenDeVuelta } = await this.volver.execute({
      suscripcionId: inscripcion.suscripcionId,
      token,
    });
    // Como Flow: después de cobrar, avisa cada pago por su lado.
    for (const aviso of this.simulada.tomarAvisosPendientes()) {
      await this.confirmar.execute({ token: aviso });
    }
    return { url: this.enlaces.pestanaPlan(subdominio, resultado, origenDeVuelta) };
  }
}
