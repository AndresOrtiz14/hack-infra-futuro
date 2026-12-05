import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class FijarTopeFiadoDto {
  @ApiPropertyOptional({
    example: 50000,
    description: 'Hasta cuánto se le fía. Sin este campo (o null) queda sin tope',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  tope?: number | null;

  @ApiPropertyOptional({ description: 'La clave de un administrador, tipeada de nuevo' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  clave?: string;
}
