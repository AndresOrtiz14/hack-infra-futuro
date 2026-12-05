import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

/**
 * El cuerpo de anular un cobro: la clave de un administrador. Es opcional en
 * la forma para que, si falta, la respuesta diga "esa no es una clave de
 * administrador" y no un error de validación.
 */
export class AnularCobroDto {
  @ApiPropertyOptional({ description: 'La clave de un administrador' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  clave?: string;
}
