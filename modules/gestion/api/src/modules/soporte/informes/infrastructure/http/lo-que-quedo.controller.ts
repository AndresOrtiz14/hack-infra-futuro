import { BadRequestException, Controller, ForbiddenException, Get, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import type { TokenAcceso } from '@modules/identidad/domain/value-objects/token-acceso.vo';
import { FinDelDiaDelNegocio } from '@shared/infrastructure/nest/fin-del-dia-del-negocio';
import { LoQueQuedo, loQueQuedo } from '../../application/lo-que-quedo';
import { LoQueQuedoQuery } from '../persistence/lo-que-quedo.query';

const DIA = /^\d{4}-\d{2}-\d{2}$/;
/** Un año y un día, como el Excel. */
const DIAS_MAXIMOS = 367;

export interface LoQueQuedoDelPeriodo extends LoQueQuedo {
  desde: string;
  hasta: string;
}

/**
 * LO QUE QUEDÓ DEL PERÍODO (19-10-2026): ventas netas menos el costo de lo
 * vendido menos los gastos. Lo usan el Resumen (el mes) y Reportes (el período
 * elegido), así los dos dicen lo mismo.
 *
 * NO EXIGE EL MÓDULO DE GASTOS (28-11-2026). Pedía Gastos encendido, así que
 * el negocio que no anota gastos se quedaba sin saber si ganó, aunque el Excel
 * de Reportes sí lo traía. Ahora entra por Gastos, por Reportes o por el
 * Resumen (que no se apaga), y además la persona tiene que tener Reportes, o
 * Ventas y Gastos: el que solo anota gastos no se lleva las ventas por acá, y
 * el que solo vende no se lleva los gastos. Los gastos anotados se restan
 * igual: si el negocio apagó Gastos después, siguen siendo plata que salió.
 */
@ApiTags('informes')
@RequiereModulo('gastos', 'reportes', 'dashboard')
@Controller('informes')
export class LoQueQuedoController {
  constructor(
    private readonly consulta: LoQueQuedoQuery,
    /** Las ventas van por el día del negocio, con la hora en que termina. */
    private readonly finDelDia: FinDelDiaDelNegocio,
  ) {}

  @Get('lo-que-quedo')
  @ApiOperation({ summary: 'Ventas netas menos el costo de lo vendido menos los gastos del período' })
  @ApiQuery({ name: 'desde', description: 'Día chileno AAAA-MM-DD' })
  @ApiQuery({ name: 'hasta', description: 'Día chileno AAAA-MM-DD' })
  async delPeriodo(
    @Query('desde') desde: string,
    @Query('hasta') hasta: string,
    @Req() req: { user?: TokenAcceso },
  ): Promise<LoQueQuedoDelPeriodo> {
    const usuario = req.user;
    const tiene = (modulo: string) => usuario?.esAdmin === true || usuario?.modulos.includes(modulo) === true;
    if (!tiene('reportes') && !(tiene('ventas') && tiene('gastos'))) {
      throw new ForbiddenException('Para ver lo que quedó necesitas el permiso de Reportes, o el de Ventas y el de Gastos.');
    }
    if (!DIA.test(desde ?? '') || !DIA.test(hasta ?? '') || desde > hasta) {
      throw new BadRequestException('Elige el período: desde y hasta como AAAA-MM-DD, desde antes que hasta.');
    }
    const dias = (Date.parse(`${hasta}T12:00:00Z`) - Date.parse(`${desde}T12:00:00Z`)) / 86_400_000 + 1;
    if (dias > DIAS_MAXIMOS) throw new BadRequestException('Mira hasta un año de una vez.');
    const limites = await this.finDelDia.limites(desde, hasta);
    const partes = await this.consulta.partes(limites.desde, limites.hasta, desde, hasta);
    return { desde, hasta, ...loQueQuedo(partes) };
  }
}
