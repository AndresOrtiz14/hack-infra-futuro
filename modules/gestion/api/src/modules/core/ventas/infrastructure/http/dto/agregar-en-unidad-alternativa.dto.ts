import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, IsPositive, IsString, MinLength } from 'class-validator';

export class AgregarEnUnidadAlternativaDto {
  @ApiProperty({ example: 'a3f1...' })
  @IsString()
  @MinLength(1)
  productoId!: string;

  @ApiProperty({
    example: 3,
    description: 'Cuántas de la segunda unidad se lleva (tres paltas)',
  })
  @IsNumber()
  @IsPositive()
  cantidad!: number;
}
