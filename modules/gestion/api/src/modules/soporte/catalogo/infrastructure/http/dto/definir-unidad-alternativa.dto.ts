import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsNumber, IsPositive, IsString, Min, ValidateIf } from 'class-validator';

/** Los tres juntos, o los tres en `null` para sacar la segunda unidad. */
export class DefinirUnidadAlternativaDto {
  @ApiPropertyOptional({
    example: 'unidad',
    nullable: true,
    description: 'Cómo se llama la otra forma de venderlo',
  })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  unidad?: string | null;

  @ApiPropertyOptional({ example: 600, nullable: true, description: 'Lo que se cobra por una' })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsInt()
  @Min(0)
  precio?: number | null;

  @ApiPropertyOptional({
    example: 0.25,
    nullable: true,
    description: 'Cuánto de la unidad base entra en una (una palta pesa 0,25 kg)',
  })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsNumber()
  @IsPositive()
  equivalencia?: number | null;
}
