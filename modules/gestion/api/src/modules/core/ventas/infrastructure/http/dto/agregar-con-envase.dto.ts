import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsNumber, IsPositive, IsString, Min, MinLength, IsOptional } from 'class-validator';

export class AgregarConEnvaseDto {
  @ApiProperty({ example: 'a3f1...' })
  @IsString()
  @MinLength(1)
  productoId!: string;

  @ApiProperty({ example: 6, description: 'Cuántas unidades lleva el cliente' })
  @IsNumber()
  @IsPositive()
  cantidad!: number;

  @ApiPropertyOptional({
    example: 4,
    description: 'Cuántos cascos vacíos trajo. Se le cobra envase solo por los que no trajo.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  envasesDevueltos?: number;
}
