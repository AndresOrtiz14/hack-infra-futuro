import { Body, Controller, HttpCode, Param, Post, Redirect } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '@shared/infrastructure/nest/public.decorator';
import {
  AVISOS_DE_PASARELA_POR_MINUTO,
  CONSULTAS_PUBLICAS_POR_MINUTO,
  TopePorIp,
} from '@shared/infrastructure/nest/tope-por-ip';
import { VolverDeLaInscripcionUseCase } from '../../application/volver-de-la-inscripcion.use-case';
import { ConfirmarPagoNotificadoUseCase } from '../../application/confirmar-pago-notificado.use-case';
import { EnlacesDeCobro } from '../configuracion/configuracion-de-pasarela';
import { TokenDeLaPasarelaDto } from './dto/token-de-la-pasarela.dto';

/**
 * LO QUE LLEGA DE LA PASARELA. Público: ni el navegador que vuelve de Flow ni
 * el aviso de un pago traen la sesión del comerciante.
 *
 * Que sea público no abre nada: lo único que se recibe es un token, y con él
 * se le PREGUNTA a la pasarela qué pasó (O3-RN1). Un token inventado no
 * corresponde a ningún pago ni a ninguna inscripción.
 */
@ApiTags('suscripcion')
@Controller('suscripcion/pasarela')
export class PasarelaController {
  constructor(
    private readonly volver: VolverDeLaInscripcionUseCase,
    private readonly confirmar: ConfirmarPagoNotificadoUseCase,
    private readonly enlaces: EnlacesDeCobro,
  ) {}

  /**
   * La vuelta del navegador después de inscribir la tarjeta (O3-RF5). Flow
   * hace un POST a esta dirección con `token`; se contesta con un 303 para que
   * el navegador vuelva con un GET a la pestaña Plan, en el origen desde donde
   * pidió pagar (si está en la lista) o en el subdominio del negocio.
   */
  @Post('retorno/:suscripcionId')
  @Public()
  @TopePorIp(CONSULTAS_PUBLICAS_POR_MINUTO)
  @Redirect(undefined, 303)
  @ApiOperation({ summary: 'Vuelta de la pasarela tras inscribir la tarjeta: redirige a la pestaña Plan' })
  async retorno(
    @Param('suscripcionId') suscripcionId: string,
    @Body() dto: TokenDeLaPasarelaDto,
  ): Promise<{ url: string; statusCode: number }> {
    const { resultado, subdominio, origenDeVuelta } = await this.volver.execute({ suscripcionId, token: dto.token });
    return { url: this.enlaces.pestanaPlan(subdominio, resultado, origenDeVuelta), statusCode: 303 };
  }

  /**
   * El aviso de un pago (O3-RF6). Flow espera un 200 para darlo por recibido.
   * La respuesta no dice nada del pago: quien llama no tiene por qué saber más
   * de lo que ya sabe.
   */
  @Post('confirmacion')
  @Public()
  // Holgado: Flow avisa los pagos en ráfagas y un 429 los atrasa.
  @TopePorIp(AVISOS_DE_PASARELA_POR_MINUTO)
  @HttpCode(200)
  @ApiOperation({ summary: 'Aviso de pago de la pasarela: se confirma consultándole a la pasarela' })
  async confirmacion(@Body() dto: TokenDeLaPasarelaDto): Promise<{ recibido: true }> {
    await this.confirmar.execute({ token: dto.token });
    return { recibido: true };
  }
}
