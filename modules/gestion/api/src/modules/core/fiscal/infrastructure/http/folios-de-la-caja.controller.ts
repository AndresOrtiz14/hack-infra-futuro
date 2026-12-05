import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { ApartarFoliosParaLaCajaUseCase } from '../../application/caf/apartar-folios-para-la-caja.use-case';
import { VerFoliosDeLaCajaUseCase } from '../../application/caf/ver-folios-de-la-caja.use-case';
import { ApartarFoliosDeLaCajaDto, FoliosDeLaCajaQueryDto } from './dto/folios-de-la-caja.dto';
import { PermitidoParaVender } from '@shared/infrastructure/nest/permitido-para-vender.decorator';

/**
 * LOS FOLIOS DE LA CAJA INSTALADA (30-10-2026): la caja se aparta números de
 * boleta para imprimir con folio aunque se quede sin internet.
 *
 * Con el módulo de VENTAS y no con el de configuración ni el fiscal: lo pide
 * la caja mientras vende, con la sesión del cajero, y un cajero no configura
 * la facturación electrónica. Apartar no carga folios ni toca el certificado:
 * solo separa números de los que el dueño ya cargó.
 */
@ApiTags('fiscal')
@RequiereModulo('ventas')
// Es vender: sigue andando con el plan en pausa (02-11-2026).
@PermitidoParaVender()
@Controller('fiscal/folios/de-la-caja')
export class FoliosDeLaCajaController {
  constructor(
    private readonly apartar: ApartarFoliosParaLaCajaUseCase,
    private readonly ver: VerFoliosDeLaCajaUseCase,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Aparta folios de boleta seguidos para una caja instalada' })
  apartarFolios(@Body() dto: ApartarFoliosDeLaCajaDto) {
    return this.apartar.execute({
      dispositivoId: dto.dispositivoId,
      // La caja está en un local: desde el consolidado no se aparta nada.
      sucursalId: SucursalContext.paraEscribir('apartar folios para la caja'),
      tipoDte: dto.tipoDte,
      cantidad: dto.cantidad,
      claveIdempotencia: dto.claveIdempotencia ?? null,
      hoy: new Date(),
    });
  }

  @Get()
  @ApiOperation({
    summary: 'Los folios apartados de una caja, con los que ya usó y los que le quedan',
  })
  listar(@Query() query: FoliosDeLaCajaQueryDto) {
    return this.ver.execute(query.dispositivoId);
  }
}
