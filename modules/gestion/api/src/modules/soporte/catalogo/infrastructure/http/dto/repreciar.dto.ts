import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayNotEmpty, IsArray, IsInt, IsOptional, IsString, Min, MinLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

export class NuevoPrecioDto {
  @ApiProperty({ example: 'a3f1...' })
  @IsString()
  @MinLength(1)
  productoId!: string;

  @ApiPropertyOptional({ example: 1490, description: 'Precio final en CLP (entero). Sin esto, no se toca' })
  @IsOptional()
  @IsInt()
  @Min(0)
  precio?: number;

  @ApiPropertyOptional({ example: 900, description: 'Costo nuevo en CLP (entero). Sin esto, no se toca' })
  @IsOptional()
  @IsInt()
  @Min(0)
  costo?: number;
}

/** El estado final de los precios que se tocaron; los que no vienen no cambian. */
export class RepreciarDto {
  @ApiProperty({ type: [NuevoPrecioDto] })
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => NuevoPrecioDto)
  precios!: NuevoPrecioDto[];
}
