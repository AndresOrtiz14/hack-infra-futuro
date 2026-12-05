import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, Min } from 'class-validator';

/**
 * Códigos de tipo de DTE que acepta el catálogo del SII (ver
 * `TipoDte.desdeCodigo`, RN-01): 33 factura, 34 factura exenta, 39 boleta,
 * 41 boleta exenta, 52 guía de despacho, 56 nota de débito, 61 nota de
 * crédito.
 */
const CODIGOS_TIPO_DTE = [33, 34, 39, 41, 52, 56, 61] as const;

/** Solicita al SII un nuevo rango de folios (CAF) para un tipo de DTE. */
export class SolicitarCafDto {
  @ApiProperty({ enum: CODIGOS_TIPO_DTE, example: 33, description: 'Código de tipo de DTE del catálogo SII (33 factura, 39 boleta, etc.)' })
  @Type(() => Number)
  @IsInt()
  @IsIn(CODIGOS_TIPO_DTE)
  tipoDte!: number;

  @ApiProperty({ example: 100, description: 'Cantidad de folios a solicitar (entero, > 0)' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  cantidad!: number;
}
