import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsPositive, IsString, MinLength } from 'class-validator';

export class AgregarPackDto {
  @ApiProperty({ example: 'a3f1...' })
  @IsString()
  @MinLength(1)
  productoId!: string;

  @ApiProperty({ example: 2, description: 'Cuántos packs lleva. Entero: medio pack no existe.' })
  @IsInt()
  @IsPositive()
  packs!: number;
}
