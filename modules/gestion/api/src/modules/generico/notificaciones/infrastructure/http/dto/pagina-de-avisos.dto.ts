import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { AVISOS_POR_VEZ, MAXIMO_DE_AVISOS_POR_VEZ } from '../../../application/listar-no-leidas.use-case';

/** Lo que pide la campana para dibujar sus avisos (`GET /notificaciones/pagina`). */
export class PaginaDeAvisosDto {
  @ApiPropertyOptional({ example: AVISOS_POR_VEZ, description: `Cuántos, de los más nuevos, hasta ${MAXIMO_DE_AVISOS_POR_VEZ}.` })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAXIMO_DE_AVISOS_POR_VEZ)
  limite?: number;

  @ApiPropertyOptional({ example: 0, description: 'Cuántos de los más nuevos se saltan, para pedir los que siguen.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  saltar?: number;
}
