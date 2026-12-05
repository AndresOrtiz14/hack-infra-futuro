import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

/** Una presentación: la lata, el six-pack, la caja. */
export class PresentacionDto {
  @ApiPropertyOptional({ description: 'El id de una que ya tiene, para corregirla. Sin id, es nueva.' })
  @IsOptional()
  @IsString()
  id?: string | null;

  @ApiProperty({ example: 'Six-pack' })
  @IsString()
  @MaxLength(60)
  nombre!: string;

  @ApiProperty({ example: 6, description: 'Cuánto de la unidad base trae (6 latas, 0,25 kg)' })
  @IsNumber()
  @IsPositive()
  equivalencia!: number;

  @ApiPropertyOptional({
    example: 6500,
    nullable: true,
    description: 'Lo que se cobra por una. null = el precio base por lo que trae',
  })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsInt()
  @Min(0)
  precio?: number | null;

  @ApiPropertyOptional({ example: '7802100000012', nullable: true, description: 'Su propio código de barras' })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  @MaxLength(20)
  codigo?: string | null;

  @ApiPropertyOptional({ type: [String], description: 'Todos sus códigos, cuando se mandan enteros' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  codigos?: string[];

  @ApiProperty({ example: true })
  @IsBoolean()
  paraVender!: boolean;

  @ApiProperty({ example: false })
  @IsBoolean()
  paraComprar!: boolean;
}

/** La lista entera de la ficha. */
export class DefinirPresentacionesDto {
  @ApiProperty({ type: [PresentacionDto] })
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => PresentacionDto)
  presentaciones!: PresentacionDto[];
}

/** Una presentación nueva, sin id. */
export class AgregarPresentacionDto extends PresentacionDto {}

/** "Este producto es una presentación de otro". */
export class JuntarComoPresentacionDto {
  @ApiProperty({ description: 'El producto del que es presentación (la lata)' })
  @IsUUID()
  productoBaseId!: string;

  @ApiPropertyOptional({ example: 'Six-pack', description: 'Sin nombre, queda el de la ficha vieja' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  nombre?: string | null;

  @ApiProperty({ example: 6, description: 'Cuánto del producto base trae una' })
  @IsNumber()
  @IsPositive()
  equivalencia!: number;

  @ApiPropertyOptional({ example: 6500, nullable: true, description: 'Sin precio, el que tenía la ficha vieja' })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsInt()
  @Min(0)
  precio?: number | null;

  @ApiProperty({ example: true })
  @IsBoolean()
  paraVender!: boolean;

  @ApiProperty({ example: false })
  @IsBoolean()
  paraComprar!: boolean;
}
