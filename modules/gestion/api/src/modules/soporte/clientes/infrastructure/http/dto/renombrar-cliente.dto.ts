import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class RenombrarClienteDto {
  @ApiProperty({ example: 'Comercial Los Andes Limitada' })
  @IsString()
  @MinLength(1)
  nuevoNombre!: string;
}
