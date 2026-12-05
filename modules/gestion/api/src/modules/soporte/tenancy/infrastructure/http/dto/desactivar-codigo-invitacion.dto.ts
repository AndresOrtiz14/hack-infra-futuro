import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class DesactivarCodigoInvitacionDto {
  @ApiProperty({ example: 'PROMO2026', description: 'Código a desactivar' })
  @IsString()
  @MinLength(1)
  codigo!: string;
}
