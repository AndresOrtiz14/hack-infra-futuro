import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CODIGOS_ILA, type CodigoIla } from '@shared/domain/impuesto-a-las-bebidas';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';

export class CrearProductoDto {
  @ApiPropertyOptional({
    example: 'CR-470',
    nullable: true,
    description: 'El código propio del negocio, aparte del de barras. Único en el negocio; vacío o null lo saca',
  })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  @MaxLength(40)
  sku?: string | null;

  @ApiProperty({ example: 'Cerveza Cristal 1L' })
  @IsString()
  @MinLength(1)
  nombre!: string;

  @ApiProperty({ example: 2490, description: 'Precio en CLP (entero)' })
  @IsInt()
  @Min(0)
  precio!: number;

  @ApiProperty({ enum: ['19', '0'], example: '19', description: "IVA: '19' o '0' (exento)" })
  @IsIn(['19', '0'])
  tasaIva!: string;

  @ApiPropertyOptional({ example: 'CRISTAL1L' })
  @IsOptional()
  @IsString()
  codigo?: string;

  @ApiPropertyOptional({ example: 'Botella' })
  @IsOptional()
  @IsString()
  unidad?: string;

  @ApiPropertyOptional({
    example: 'Cristal',
    description: 'La marca, para saber después cuál se mueve y cuál está parada',
  })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  marca?: string;

  @ApiPropertyOptional({ example: 'Cervezas', description: 'La categoría, texto libre: la góndola y el informe' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  categoria?: string;

  @ApiPropertyOptional({ example: 1200, description: 'Costo en CLP (entero)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  costo?: number;

  @ApiPropertyOptional({ example: 6, description: 'Umbral de alerta de stock; admite decimales (kg)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  stockMinimo?: number;

  @ApiPropertyOptional({
    example: true,
    description: 'Bebida alcohólica: queda sujeta a la restricción horaria de venta',
  })
  @IsOptional()
  @IsBoolean()
  esAlcohol?: boolean;

  @ApiPropertyOptional({
    example: true,
    description: 'Lo arma la cocina: no lleva stock propio (bajan sus insumos, por la receta)',
  })
  @IsOptional()
  @IsBoolean()
  sePrepara?: boolean;

  @ApiPropertyOptional({
    enum: CODIGOS_ILA,
    description:
      "Impuesto a las bebidas, con el código del SII: '24' licores, '25' vinos, '26' cervezas, " +
      "'27' bebidas, '271' bebidas con mucha azúcar. Sin valor, no paga",
  })
  @IsOptional()
  @IsIn(CODIGOS_ILA)
  codigoIla?: CodigoIla;

  @ApiPropertyOptional({
    description:
      'El precio no calza (más de 3 veces el de antes, menos de un tercio, o un margen de más de 300 %) y quien lo escribió dijo que sí. Sin esto, ese precio contesta PRECIO_FUERA_DE_RANGO',
  })
  @IsOptional()
  @IsBoolean()
  confirmarPrecio?: boolean;
}
