import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { MAXIMO_FOLIOS_DE_LA_CAJA_POR_PEDIDO } from '../../../application/caf/apartar-folios-para-la-caja.use-case';
import {
  MAXIMO_DEL_MOTIVO,
  MOTIVO_CAJA_PERDIDA,
} from '../../../application/caf/anular-folios-de-la-caja.use-case';

/** La caja instalada pide folios de boleta para imprimir sin internet. */
export class ApartarFoliosDeLaCajaDto {
  @ApiProperty({
    description: 'El identificador de la caja instalada (lo genera la caja una vez y no cambia).',
  })
  @IsUUID()
  dispositivoId!: string;

  @ApiPropertyOptional({
    enum: [39, 41],
    example: 39,
    description: '39 boleta (por defecto) o 41 boleta exenta.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsIn([39, 41])
  tipoDte?: number;

  @ApiProperty({
    example: 50,
    description: `Cuántos folios seguidos apartar, de 1 a ${MAXIMO_FOLIOS_DE_LA_CAJA_POR_PEDIDO}.`,
  })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAXIMO_FOLIOS_DE_LA_CAJA_POR_PEDIDO)
  cantidad!: number;

  @ApiPropertyOptional({
    maxLength: 100,
    description: 'La misma clave en un reintento devuelve el mismo bloque, sin apartar otro.',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  claveIdempotencia?: string;
}

export class FoliosDeLaCajaQueryDto {
  @ApiProperty({ description: 'La caja instalada de la que se quieren ver los folios.' })
  @IsUUID()
  dispositivoId!: string;
}

/** Anular lo que una caja apartó y no usó, con la clave de un administrador. */
export class AnularFoliosDeLaCajaDto {
  @ApiProperty({ description: 'La caja instalada que se perdió o se reinstaló.' })
  @IsUUID()
  dispositivoId!: string;

  @ApiPropertyOptional({
    maxLength: MAXIMO_DEL_MOTIVO,
    description: `Por qué se anulan. Si no viene: "${MOTIVO_CAJA_PERDIDA}".`,
  })
  @IsOptional()
  @IsString()
  @MaxLength(MAXIMO_DEL_MOTIVO)
  motivo?: string;

  @ApiProperty({ description: 'La clave de un administrador del negocio, tipeada de nuevo.' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  clave!: string;
}
