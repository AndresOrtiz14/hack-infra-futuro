import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';

/** Cambios parciales de los módulos activos del tenant (flags de la UI). */
export class ActualizarModulosDto {
  @ApiPropertyOptional({ example: true, description: 'Controla stock' })
  @IsOptional()
  @IsBoolean()
  stockActivo?: boolean;

  @ApiPropertyOptional({ example: true, description: 'Usa remitos / guías' })
  @IsOptional()
  @IsBoolean()
  usaRemitos?: boolean;

  @ApiPropertyOptional({ example: false, description: 'Usa producción' })
  @IsOptional()
  @IsBoolean()
  usaProduccion?: boolean;

  @ApiPropertyOptional({ example: false, description: 'Emite documentos con el SII' })
  @IsOptional()
  @IsBoolean()
  emiteConSii?: boolean;
}
