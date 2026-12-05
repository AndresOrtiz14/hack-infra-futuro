import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { CODIGO_SII, MENSAJE_CODIGO_SII } from './codigo-sii';

/** Lo que no viene, no se toca; `null` borra el dato (mismo criterio que el resto). */
export class CorregirSucursalDto {
  @ApiPropertyOptional({ example: 'Sucursal Centro' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  nombre?: string;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  @MaxLength(20)
  @Matches(CODIGO_SII, { message: MENSAJE_CODIGO_SII })
  codigoSii?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  @MaxLength(200)
  direccion?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'Concepción' })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  @MaxLength(60)
  comuna?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '22:30', description: 'C5: hora de cierre del local (HH:MM, hora chilena). null la apaga.' })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  @MaxLength(5)
  horaDeCierre?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'La clave de un administrador, para cambiar el código SII sin serlo.' })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  @MaxLength(200)
  claveAdmin?: string | null;
}
