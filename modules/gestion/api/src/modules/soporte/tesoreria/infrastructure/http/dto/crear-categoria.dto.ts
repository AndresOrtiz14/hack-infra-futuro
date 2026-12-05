import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class CrearCategoriaDto {
  @ApiProperty({ example: 'Delivery', description: 'Nombre de la categoría, único en el negocio' })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  nombre!: string;
}
