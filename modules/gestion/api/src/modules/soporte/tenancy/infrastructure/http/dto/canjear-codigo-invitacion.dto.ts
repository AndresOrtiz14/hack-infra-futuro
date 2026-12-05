import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class CanjearCodigoInvitacionDto {
  @ApiProperty({ example: 'PROMO2026', description: 'Código a canjear' })
  @IsString()
  @MinLength(1)
  codigo!: string;
}
