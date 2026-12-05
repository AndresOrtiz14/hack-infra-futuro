import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class InsumoDeRecetaDto {
  @ApiProperty({ example: 'a3f1...', description: 'Producto del catálogo que se consume' })
  @IsString()
  @MinLength(1)
  insumoId!: string;

  @ApiProperty({ example: 0.15, description: 'Cuánto consume UNA unidad del plato' })
  @IsNumber()
  @IsPositive()
  cantidad!: number;

  @ApiPropertyOptional({
    example: 'g',
    description: 'En qué unidad está escrita la línea. Vacío = la misma del insumo',
  })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  unidad?: string;
}

export class DefinirRecetaDto {
  @ApiProperty({ type: [InsumoDeRecetaDto] })
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => InsumoDeRecetaDto)
  insumos!: InsumoDeRecetaDto[];
}
