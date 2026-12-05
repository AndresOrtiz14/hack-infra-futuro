import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayNotEmpty, IsArray, IsNumber, IsOptional, IsPositive, IsString, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class ProduccionItemDto {
  @ApiProperty({ example: 'a3f1...' })
  @IsString()
  @MinLength(1)
  productoId!: string;

  @ApiProperty({ example: 120, description: 'Cuánto se hizo; admite decimales (kilos)' })
  @IsNumber()
  @IsPositive()
  cantidad!: number;
}

/** La horneada completa: lo que se hizo hoy, producto por producto. */
export class RegistrarProduccionDto {
  @ApiProperty({ type: [ProduccionItemDto] })
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => ProduccionItemDto)
  items!: ProduccionItemDto[];

  @ApiPropertyOptional({
    example: 'Primera',
    description:
      'Cómo se llama esta horneada. Sin esto se agrupa igual por la hora, pero cuesta más leerla',
  })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  tanda?: string;

  @ApiPropertyOptional({
    example: '5f0c2c6e-9c1a-4f10-8db3-2f4c9a5b7e21',
    description:
      'Identidad de ESTA carga, OBLIGATORIA desde el 29-11-2026: un uuid que la pantalla genera al ' +
      'abrir el formulario y reenvía tal cual si reintenta. Con ella, el doble toque o el reintento ' +
      'por wifi caído no duplican la horneada, y la respuesta distingue "registrado" de "ya estaba". ' +
      'Sin ella responde 409 PRODUCCION_SIN_CLAVE y no anota nada',
  })
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(64)
  claveIdempotencia?: string;
}
