import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';

/** Llevar plata de la caja de un local a la de otro (24-10-2026). */
export class PlataEntreLocalesDto {
  @ApiProperty({ description: 'La caja del local de donde sale la plata' })
  @IsString()
  origenId!: string;

  @ApiProperty({ description: 'La caja del local adonde llega' })
  @IsString()
  destinoId!: string;

  @ApiProperty({ example: 50000, description: 'Cuánto, CLP' })
  @IsInt()
  @Min(1)
  monto!: number;

  @ApiProperty({ example: 'Sencillo para el Norte', description: 'Por qué. Obligatorio.' })
  @IsString()
  @MinLength(3, { message: 'Escribe el motivo: por qué la plata pasa de un local a otro' })
  @MaxLength(120)
  motivo!: string;

  @ApiProperty({ description: 'La clave de un administrador' })
  @IsString()
  @MaxLength(200)
  claveAdmin!: string;

  @ApiPropertyOptional({ description: 'Dos llamadas con la misma clave son UN solo traslado' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  claveDeTraslado?: string;
}
