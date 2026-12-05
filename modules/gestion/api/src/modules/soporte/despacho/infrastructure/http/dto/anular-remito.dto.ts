import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

/**
 * El cuerpo de anular una guía: la clave de un administrador. Es opcional en
 * la forma para que, si falta, la respuesta diga "hace falta la clave de un
 * administrador" y no un error de validación.
 */
export class AnularRemitoDto {
  @ApiPropertyOptional({ description: 'La clave de un administrador. Anular una guía ya despachada la pide.' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  clave?: string;
}
