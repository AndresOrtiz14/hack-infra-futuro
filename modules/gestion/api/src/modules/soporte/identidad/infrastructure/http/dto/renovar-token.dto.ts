import { ApiProperty } from '@nestjs/swagger';
import { IsString } from 'class-validator';

export class RenovarTokenDto {
  @ApiProperty({ description: 'Refresh token obtenido al hacer login' })
  @IsString()
  refreshToken!: string;
}
