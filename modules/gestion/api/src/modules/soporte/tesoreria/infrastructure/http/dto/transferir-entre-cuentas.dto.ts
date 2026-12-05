import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';

/** Pasar plata entre dos cuentas cualesquiera del negocio, con motivo. */
export class TransferirEntreCuentasDto {
  @ApiProperty({ description: 'De qué cuenta sale la plata' })
  @IsString()
  origenId!: string;

  @ApiProperty({ description: 'A qué cuenta llega' })
  @IsString()
  destinoId!: string;

  @ApiProperty({ example: 50000, description: 'Cuánto, CLP' })
  @IsInt()
  @Min(1)
  monto!: number;

  @ApiProperty({ example: 'Sencillo para la caja', description: 'Por qué. Obligatorio.' })
  @IsString()
  @MinLength(3, { message: 'Escribe el motivo: por qué la plata pasa de una cuenta a otra' })
  @MaxLength(120)
  motivo!: string;

  @ApiPropertyOptional({ description: 'Dos llamadas con la misma clave son UN solo traspaso' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  claveDeTransferencia?: string;
}
