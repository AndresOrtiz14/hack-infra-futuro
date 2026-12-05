import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class CrearCategoriaGastoDto {
  @ApiProperty({ example: 'Combustible' })
  @IsString()
  @MinLength(1)
  nombre!: string;
}
