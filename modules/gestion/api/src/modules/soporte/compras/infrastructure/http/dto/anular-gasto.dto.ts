import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class AnularGastoDto {
  @ApiPropertyOptional({ description: 'La clave de un administrador. Solo para anular un gasto de otro día.' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  clave?: string;
}
