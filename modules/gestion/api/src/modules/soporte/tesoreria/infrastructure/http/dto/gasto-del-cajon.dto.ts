import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';

/** Un gasto del negocio pagado con la plata del cajón: monto, categoría y qué se pagó. */
export class GastoDelCajonDto {
  @ApiProperty({ example: 12000, description: 'Cuánto, CLP entero > 0' })
  @IsInt()
  @Min(1)
  monto!: number;

  @ApiProperty({ description: 'La categoría de gasto (luz, mercadería, aseo)' })
  @IsString()
  categoriaId!: string;

  @ApiProperty({ example: 'Boleta de la luz', description: 'Qué se pagó' })
  @IsString()
  @MinLength(2, { message: 'Escribe qué se pagó' })
  @MaxLength(150)
  descripcion!: string;

  @ApiPropertyOptional({ description: 'Dos llamadas con la misma clave son UN solo gasto' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  claveDeGasto?: string;
}
