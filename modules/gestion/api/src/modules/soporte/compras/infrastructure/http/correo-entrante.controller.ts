import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  PayloadTooLargeException,
  Post,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '@shared/infrastructure/nest/public.decorator';
import { AVISOS_DE_PASARELA_POR_MINUTO, TopePorIp } from '@shared/infrastructure/nest/tope-por-ip';
import { ModuloLibre } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import {
  LoQueSeHizoConElCorreo,
  RecibirCorreoConFacturasUseCase,
} from '../../application/bandeja/recibir-correo-con-facturas.use-case';
import { adjuntosDelCorreo } from '../correo/adjuntos-del-correo';

/** Un correo con el PDF de la factura pesa unos cientos de KB; esto deja holgura. */
const TOPE_DEL_CORREO = 15 * 1024 * 1024;

/**
 * POR DONDE ENTRAN LOS CORREOS DE LA CASILLA DE FACTURAS.
 *
 * Los proveedores mandan sus facturas a `<negocio>@facturas.higestio.com`. El
 * servicio de correo de Cloudflare recibe ese correo y lo reenvía acá entero,
 * tal cual llegó, con la dirección de destino en `x-para` (ver
 * `infra/casilla-de-facturas`).
 *
 * Público porque Cloudflare no trae sesión. Lo que lo protege es la llave
 * compartida (`CASILLA_LLAVE`): sin ella, o con otra, 401 y no se lee nada. Sin
 * la variable configurada responde 503 y no entra nada, que es la forma segura
 * de fallar: el Worker, ante cualquier respuesta que no sea 200, guarda una
 * copia en el respaldo, así que ningún correo se pierde mientras tanto.
 *
 * El cuerpo viaja como `message/rfc822`, el correo crudo, y no como JSON: así
 * no hay que codificarlo ni pasar por el tope de 2 MB del JSON, que un correo
 * con el PDF de la factura puede pasar.
 */
@ApiTags('compras')
@Controller('correo-entrante')
export class CorreoEntranteController {
  constructor(private readonly recibir: RecibirCorreoConFacturasUseCase) {}

  @Post('facturas')
  @Public()
  // Como los avisos de las pasarelas: los correos llegan desde Cloudflare y
  // después de una caída se entregan de a muchos juntos.
  @TopePorIp(AVISOS_DE_PASARELA_POR_MINUTO)
  @ModuloLibre()
  @HttpCode(200)
  @ApiOperation({ summary: 'Recibe un correo de la casilla de facturas (lo manda Cloudflare)' })
  async facturas(
    @Headers('x-llave-de-la-casilla') llave: string | undefined,
    @Headers('x-para') para: string | undefined,
    @Req() pedido: IncomingMessage,
  ): Promise<LoQueSeHizoConElCorreo> {
    if ((process.env.CASILLA_LLAVE ?? '').length < 32) {
      throw new ServiceUnavailableException({
        statusCode: 503,
        code: 'CASILLA_SIN_CONFIGURAR',
        message: 'La casilla de facturas no está encendida.',
      });
    }
    if (!llaveValida(llave)) {
      throw new UnauthorizedException({
        statusCode: 401,
        code: 'LLAVE_DE_LA_CASILLA_INVALIDA',
        message: 'El correo no viene de la casilla de facturas.',
      });
    }
    const crudo = await leerCuerpo(pedido);
    if (crudo.length === 0 || !para) {
      throw new BadRequestException({
        statusCode: 400,
        code: 'CORREO_VACIO',
        message: 'Llegó un correo sin contenido o sin destinatario.',
      });
    }
    const correo = await adjuntosDelCorreo(crudo);
    return this.recibir.execute({ para, remitente: correo.remitente, adjuntos: correo.adjuntos }, new Date());
  }
}

function llaveValida(llave: string | undefined): boolean {
  const esperada = process.env.CASILLA_LLAVE ?? '';
  if (esperada.length < 32 || llave === undefined) return false;
  const a = Buffer.from(llave);
  const b = Buffer.from(esperada);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** El cuerpo crudo, con tope: el parser de JSON no lo toca porque no es JSON. */
async function leerCuerpo(pedido: IncomingMessage): Promise<Buffer> {
  const yaLeido = (pedido as IncomingMessage & { body?: unknown }).body;
  if (Buffer.isBuffer(yaLeido)) return yaLeido;
  const trozos: Buffer[] = [];
  let largo = 0;
  for await (const trozo of pedido) {
    const buffer = Buffer.isBuffer(trozo) ? trozo : Buffer.from(trozo as string);
    largo += buffer.length;
    if (largo > TOPE_DEL_CORREO) {
      throw new PayloadTooLargeException({
        statusCode: 413,
        code: 'CORREO_DEMASIADO_GRANDE',
        message: 'El correo pesa más de 15 MB.',
      });
    }
    trozos.push(buffer);
  }
  return Buffer.concat(trozos);
}
