import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsNumber, IsPositive, IsString, ValidateIf } from 'class-validator';

/**
 * `ValidateIf` y no `IsOptional`, como en el resto del sistema: acá `null` es un
 * valor con significado (saca el fraccionamiento), y `IsOptional` lo dejaría
 * pasar sin validar el caso en que sí viene un número.
 */
export class DefinirFraccionamientoDto {
  @ApiPropertyOptional({ example: 'Saco de 25 kg', nullable: true })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  presentacion?: string | null;

  @ApiPropertyOptional({ example: 25, nullable: true, description: 'Unidades de venta por bulto' })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsNumber()
  @IsPositive()
  unidadesPorBulto?: number | null;
}
