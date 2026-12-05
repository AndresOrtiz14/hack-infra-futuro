import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, Min, ValidateIf } from 'class-validator';

/**
 * Campo ausente = no se toca; `null` = se apaga. Por eso `ValidateIf` deja
 * pasar el null explícito sin que `IsInt` lo rechace.
 */
export class TopesDelCajonDto {
  @ApiPropertyOptional({ example: 30000, nullable: true, description: 'Con cuánto queda el cajón al cerrar' })
  @IsOptional()
  @ValidateIf((_, valor) => valor !== null)
  @IsInt()
  @Min(0)
  fondoFijo?: number | null;

  @ApiPropertyOptional({ example: 400000, nullable: true, description: 'Desde cuánto avisar que hay mucho efectivo' })
  @IsOptional()
  @ValidateIf((_, valor) => valor !== null)
  @IsInt()
  @Min(0)
  topeDeEfectivo?: number | null;
}
