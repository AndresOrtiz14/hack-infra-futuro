import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, MaxLength, MinLength, NotEquals } from 'class-validator';

/** Poner (positivo) o sacar (negativo) plata de una cuenta, con motivo. */
export class AjustarSaldoDto {
  @ApiProperty({ example: -5000, description: 'CLP entero distinto de 0: positivo pone, negativo saca' })
  @IsInt()
  @NotEquals(0, { message: 'El monto tiene que ser distinto de cero' })
  delta!: number;

  @ApiProperty({ example: 'Vuelto que se devolvió al banco', description: 'Por qué. Obligatorio.' })
  @IsString()
  @MinLength(3, { message: 'Escribe el motivo: por qué entra o sale esta plata' })
  @MaxLength(150)
  motivo!: string;

  @ApiPropertyOptional({ description: 'Dos llamadas con la misma clave son UN solo ajuste' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  claveDeAjuste?: string;
}
