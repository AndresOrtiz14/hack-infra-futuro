import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsNumber, IsPositive, Min, ValidateIf } from 'class-validator';

/** Los dos juntos, o los dos en `null` para sacar el pack. */
export class DefinirPackDto {
  @ApiPropertyOptional({ example: 6, nullable: true, description: 'Unidades que lleva el cliente' })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsNumber()
  @IsPositive()
  unidades?: number | null;

  @ApiPropertyOptional({ example: 6990, nullable: true, description: 'Precio del pack completo' })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsInt()
  @Min(0)
  precio?: number | null;
}
