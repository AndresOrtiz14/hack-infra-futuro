import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { Auditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { campo, cantidad, texto } from '@modules/identidad/infrastructure/nest/auditoria/textos';
import { AnularFoliosDeLaCajaUseCase } from '../../application/caf/anular-folios-de-la-caja.use-case';
import { VerCajasInstaladasUseCase } from '../../application/caf/ver-cajas-instaladas.use-case';
import { AnularFoliosDeLaCajaDto } from './dto/folios-de-la-caja.dto';
import { PermitidoParaVender } from '@shared/infrastructure/nest/permitido-para-vender.decorator';

/**
 * LAS CAJAS INSTALADAS VISTAS DESDE CONFIGURACIÓN (30-10-2026): qué folios
 * tiene apartados cada una, y anular los que no usó la que se perdió.
 *
 * Aparte del controller de la caja a propósito: aquel lo usa el cajero con el
 * módulo de ventas mientras vende; esto es de quien administra la boleta
 * electrónica, con el mismo permiso que la configuración fiscal. Anular pide
 * además la clave de un administrador, siempre: no se deshace.
 */
@ApiTags('fiscal')
@RequiereModulo('config', 'fiscal')
// Es vender: sigue andando con el plan en pausa (02-11-2026).
@PermitidoParaVender()
@Controller('fiscal/folios/de-la-caja')
export class CajasInstaladasController {
  constructor(
    private readonly ver: VerCajasInstaladasUseCase,
    private readonly anular: AnularFoliosDeLaCajaUseCase,
  ) {}

  @Get('cajas')
  @ApiOperation({
    summary: 'Las cajas instaladas del negocio con sus folios apartados, usados, sin usar y anulados',
  })
  listar() {
    return this.ver.execute();
  }

  @Post('anular')
  @HttpCode(200)
  @Auditar({
    que: 'sii.folios-de-la-caja-anulados',
    accion: 'fiscal',
    entidad: 'caja-instalada',
    objetoId: ({ body }) => texto(body.dispositivoId) || null,
    // Ni la clave ni el cuerpo entero: cuántos y por qué.
    detalle: ({ respuesta }) =>
      `Anuló ${cantidad(campo(respuesta, 'anulados'))} folios sin usar de una caja instalada`,
    datos: ({ body, respuesta }) => ({
      dispositivoId: body.dispositivoId ?? null,
      anulados: campo(respuesta, 'anulados') ?? null,
      motivo: campo(respuesta, 'motivo') ?? null,
    }),
    si: ({ respuesta }) => Number(campo(respuesta, 'anulados')) > 0,
  })
  @ApiOperation({ summary: 'Anula todos los folios sin usar de una caja instalada (pide la clave de un administrador)' })
  anularFolios(@Body() dto: AnularFoliosDeLaCajaDto) {
    return this.anular.execute({
      dispositivoId: dto.dispositivoId,
      motivo: dto.motivo ?? null,
      clave: dto.clave,
      ahora: new Date(),
    });
  }
}
