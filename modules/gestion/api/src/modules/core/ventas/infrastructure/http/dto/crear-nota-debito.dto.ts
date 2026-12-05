import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsDate, IsIn, IsOptional, IsString, IsUUID, MinLength, ValidateNested } from 'class-validator';
import { LineaVentaDto } from './linea-venta.dto';
import { CODIGOS_REFERENCIA_SII_API } from './codigo-referencia-sii.mapper';
import type { CodigoReferenciaSiiApi } from './codigo-referencia-sii.mapper';

/** Abre una nota de débito en borrador contra una venta (recargo, RN-11/RN-13). */
export class CrearNotaDebitoDto {
  @ApiProperty({
    example: '5b2d4f10-0000-4000-8000-0000000000bb',
    description: 'Id del comprobante al que recarga',
  })
  @IsUUID()
  comprobanteId!: string;

  @ApiProperty({ example: 'anula', description: 'Tipo de corrección: anula, corrige_texto o corrige_montos' })
  @IsIn(CODIGOS_REFERENCIA_SII_API)
  CodigoReferenciaSii!: CodigoReferenciaSiiApi;

  @ApiProperty({ example: 'Interés por mora', description: 'Motivo comercial obligatorio (RN-11)' })
  @IsString()
  @MinLength(1)
  motivo!: string;

  @ApiProperty({ example: '2026-07-10T12:00:00.000Z', description: 'Fecha del documento (ISO 8601)' })
  @Type(() => Date)
  @IsDate()
  fecha!: Date;

  @ApiPropertyOptional({ type: [LineaVentaDto], description: 'Ítems del recargo' })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LineaVentaDto)
  lineas?: LineaVentaDto[];
}
