import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { CODIGO_SII, MENSAJE_CODIGO_SII } from './codigo-sii';

export class AbrirSucursalDto {
  @ApiProperty({ example: 'Sucursal Centro' })
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  nombre!: string;

  @ApiPropertyOptional({
    example: '1',
    description: 'Código de sucursal del SII. Los folios y el CAF siguen siendo del RUT.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  @Matches(CODIGO_SII, { message: MENSAJE_CODIGO_SII })
  codigoSii?: string;

  @ApiPropertyOptional({ example: 'Av. Alemania 1234, Concepción' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  direccion?: string;

  @ApiPropertyOptional({ example: 'Concepción', description: 'Va con la dirección en las boletas y facturas del local.' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  comuna?: string;
}
