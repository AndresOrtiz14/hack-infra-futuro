import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsString, MinLength } from 'class-validator';

/** Mismo catálogo que `SolicitarCafDto` (RN-01): códigos de tipo de DTE del SII. */
const CODIGOS_TIPO_DTE = [33, 34, 39, 41, 52, 56, 61] as const;

/** Carga un XML de CAF de contingencia o sandbox descargado manualmente desde el SII. */
export class CargarCafManualDto {
  @ApiProperty({ example: '<AUTORIZACION>...</AUTORIZACION>', description: 'Contenido XML del CAF tal como lo entrega el SII' })
  @IsString()
  @MinLength(1)
  xml!: string;

  @ApiProperty({ enum: CODIGOS_TIPO_DTE, example: 33, description: 'Código de tipo de DTE del catálogo SII para el que se carga el CAF' })
  @Type(() => Number)
  @IsInt()
  @IsIn(CODIGOS_TIPO_DTE)
  tipoDte!: number;
}
