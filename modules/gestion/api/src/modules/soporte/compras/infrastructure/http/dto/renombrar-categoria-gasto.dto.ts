import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class RenombrarCategoriaGastoDto {
  @ApiProperty({ example: 'Combustible y peajes' })
  @IsString()
  @MinLength(1)
  nuevoNombre!: string;
}
