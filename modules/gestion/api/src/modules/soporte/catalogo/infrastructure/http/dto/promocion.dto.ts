import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsISO8601,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class ItemDeComboDto {
  @ApiProperty({ example: 'a3f1...' })
  @IsString()
  @MinLength(1)
  productoId!: string;

  @ApiProperty({ example: 6, description: 'Cuántas unidades suyas lleva el combo' })
  @IsInt()
  @Min(1)
  cantidad!: number;
}

export class CrearPromocionDto {
  @ApiPropertyOptional({
    example: 'a3f1...',
    description: 'El producto en promoción. No va en los combos: ahí son varios',
  })
  @IsOptional()
  @IsString()
  productoId?: string;

  @ApiPropertyOptional({
    example: 'Latas',
    description: 'La categoría entera, en vez de un producto: "cualquier lata, 3 por $3.000". Solo en llevando',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  categoria?: string;

  @ApiPropertyOptional({
    type: [ItemDeComboDto],
    description: 'Qué lleva el combo: "6 cervezas y 1 hielo". Al menos dos productos distintos',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ItemDeComboDto)
  items?: ItemDeComboDto[];

  @ApiProperty({ example: 'Llevando 3, $1.000', description: 'Lo que ve el cliente' })
  @IsString()
  @MinLength(1)
  nombre!: string;

  @ApiProperty({ enum: ['llevando', 'porcentaje', 'combo'] })
  @IsIn(['llevando', 'porcentaje', 'combo'])
  tipo!: 'llevando' | 'porcentaje' | 'combo';

  @ApiPropertyOptional({ example: 3, description: 'Cuántas hay que llevar' })
  @IsOptional()
  @IsInt()
  @Min(2)
  cantidad?: number;

  @ApiPropertyOptional({
    example: 1000,
    description: 'Lo que se paga por esas unidades, o lo que sale el combo completo',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  precio?: number;

  @ApiPropertyOptional({ example: 20, description: 'Cuánto se rebaja, de 1 a 100' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  porcentaje?: number;

  @ApiPropertyOptional({ example: '2026-09-15', description: 'Desde cuándo corre' })
  @IsOptional()
  @IsISO8601()
  desde?: string;

  @ApiPropertyOptional({ example: '2026-09-19', description: 'Hasta cuándo corre, inclusive' })
  @IsOptional()
  @IsISO8601()
  hasta?: string;

  @ApiPropertyOptional({ description: 'La clave de un administrador: la pide una promo que rebaja más de la mitad' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  clave?: string;
}

export class CambiarEstadoPromocionDto {
  @ApiProperty({ example: false })
  @IsBoolean()
  activa!: boolean;

  @ApiPropertyOptional({ description: 'La clave de un administrador: la pide prender una promo que rebaja más de la mitad' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  clave?: string;
}
