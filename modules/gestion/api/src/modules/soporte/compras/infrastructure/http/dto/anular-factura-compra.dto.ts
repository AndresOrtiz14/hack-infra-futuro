import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class AnularFacturaCompraDto {
  @ApiPropertyOptional({ description: 'La clave de un administrador. Anular una compra siempre la pide.' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  clave?: string;
}
