import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, Min, ValidateIf } from 'class-validator';

/** `null` saca el envase retornable del producto. */
export class DefinirEnvaseDto {
  @ApiPropertyOptional({ example: 500, nullable: true, description: 'Valor del envase en garantía' })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsInt()
  @Min(0)
  deposito?: number | null;
}
