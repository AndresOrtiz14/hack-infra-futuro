import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsDate, IsIn, IsOptional, IsString, IsUUID, MinLength, ValidateNested } from 'class-validator';
import { LineaVentaDto } from './linea-venta.dto';
import { CODIGOS_REFERENCIA_SII_API } from './codigo-referencia-sii.mapper';
import type { CodigoReferenciaSiiApi } from './codigo-referencia-sii.mapper';

/** Abre una nota de crédito en borrador contra una venta emitida (RN-11/RN-12). */
export class CrearNotaCreditoDto {
  @ApiProperty({
    example: '5b2d4f10-0000-4000-8000-0000000000bb',
    description: 'Id del comprobante al que acredita',
  })
  @IsUUID()
  comprobanteId!: string;

  @ApiProperty({ example: 'anula', description: 'Tipo de corrección: anula, corrige_texto o corrige_montos' })
  @IsIn(CODIGOS_REFERENCIA_SII_API)
  CodigoReferenciaSii!: CodigoReferenciaSiiApi;

  @ApiProperty({ example: 'Devolución de mercadería', description: 'Motivo comercial obligatorio (RN-11)' })
  @IsString()
  @MinLength(1)
  motivo!: string;

  @ApiPropertyOptional({
    enum: ['efectivo', 'tarjeta', 'a_favor'],
    example: 'efectivo',
    description:
      'Cómo se le devuelve la plata: "efectivo" saca del cajón, "tarjeta" la saca de la cuenta donde entró el cobro con tarjeta (se anuló en la máquina), "a_favor" deja saldo en la cuenta del cliente. Por defecto "a_favor".',
  })
  @IsOptional()
  @IsIn(['efectivo', 'tarjeta', 'a_favor'])
  formaDevolucion?: 'efectivo' | 'tarjeta' | 'a_favor';

  @ApiProperty({ example: '2026-07-10T12:00:00.000Z', description: 'Fecha del documento (ISO 8601)' })
  @Type(() => Date)
  @IsDate()
  fecha!: Date;

  @ApiPropertyOptional({ type: [LineaVentaDto], description: 'Ítems a acreditar' })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LineaVentaDto)
  lineas?: LineaVentaDto[];
}

/** Lo que acompaña a la emisión de la nota (29-11-2026). Sin cuerpo, como siempre. */
export class EmitirNotaCreditoDto {
  @ApiPropertyOptional({
    example: true,
    description:
      'Si lo devuelto vuelve al estante. En false (vino roto o vencido) entra y sale como merma. Por defecto true.',
  })
  @IsOptional()
  @IsBoolean()
  vuelveAlEstante?: boolean;
}
