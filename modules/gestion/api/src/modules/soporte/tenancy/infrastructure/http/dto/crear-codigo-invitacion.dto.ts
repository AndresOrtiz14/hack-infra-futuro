import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDate, IsInt, IsOptional, IsString, Min, MinLength } from 'class-validator';
import { Type } from 'class-transformer';

export class CrearCodigoInvitacionDto {
  @ApiProperty({ example: 'PROMO2026', description: 'Código de invitación (se normaliza a mayúsculas)' })
  @IsString()
  @MinLength(1)
  codigo!: string;

  @ApiProperty({ example: 5, description: 'Cantidad de usos disponibles' })
  @IsInt()
  @Min(1)
  usosMaximos!: number;

  @ApiPropertyOptional({ example: '2026-12-31T23:59:59.000Z', description: 'Fecha de vencimiento (opcional)' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  venceEl?: Date | null;
}
