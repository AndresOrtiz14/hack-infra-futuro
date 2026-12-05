import { ApiPropertyOptional } from '@nestjs/swagger';
import { CODIGOS_ILA, type CodigoIla } from '@shared/domain/impuesto-a-las-bebidas';
import { IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, MaxLength, Min, MinLength, ValidateIf, IsBoolean } from 'class-validator';

/**
 * Corrección de un producto ya cargado. Todos los campos son opcionales: lo que
 * no viene, no se toca.
 *
 * `codigo` y `costo` aceptan `null` explícito para dejarlos SIN definir, y por
 * eso usan `ValidateIf` en vez de `IsOptional` — `IsOptional` se saltea la
 * validación cuando el valor es null, así que no distingue "sacale el código"
 * de "no toques el código".
 */
export class ActualizarProductoDto {
  @ApiPropertyOptional({
    example: 'CR-470',
    nullable: true,
    description: 'El código propio del negocio, aparte del de barras. Único en el negocio; vacío o null lo saca',
  })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  @MaxLength(40)
  sku?: string | null;

  @ApiPropertyOptional({ example: 'Cerveza Cristal 1L' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  nombre?: string;

  @ApiPropertyOptional({ example: 2490, description: 'Precio en CLP (entero)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  precio?: number;

  @ApiPropertyOptional({ example: 'CRISTAL1L', nullable: true, description: 'null se lo saca' })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  codigo?: string | null;

  @ApiPropertyOptional({ example: 'Botella' })
  @IsOptional()
  @IsString()
  unidad?: string;

  @ApiPropertyOptional({ example: 'Cristal', description: 'La marca. Vacío la saca' })
  @IsOptional()
  @IsString()
  marca?: string | null;

  @ApiPropertyOptional({ example: 'Cervezas', description: 'La categoría. Vacío la saca' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  categoria?: string | null;

  @ApiPropertyOptional({ enum: ['19', '0'], description: 'Solo afecta las ventas futuras' })
  @IsOptional()
  @IsIn(['19', '0'])
  tasaIva?: string;

  @ApiPropertyOptional({ example: 1200, nullable: true, description: 'null lo deja sin definir' })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsInt()
  @Min(0)
  costo?: number | null;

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
    example: 6,
    nullable: true,
    description: 'Lo mínimo que se puede llevar. null o menos de 2 lo saca',
  })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsNumber()
  @IsPositive()
  minimoDeVenta?: number | null;

  @ApiPropertyOptional({
    example: 'Pasillo 3, rack B',
    nullable: true,
    description: 'Dónde está guardado en el depósito',
  })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  ubicacion?: string | null;

  @ApiPropertyOptional({
    enum: CODIGOS_ILA,
    nullable: true,
    description:
      "Impuesto a las bebidas, con el código del SII: '24' licores, '25' vinos, '26' cervezas, " +
      "'27' bebidas, '271' bebidas con mucha azúcar. null se lo saca",
  })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsIn(CODIGOS_ILA)
  codigoIla?: CodigoIla | null;

  @ApiPropertyOptional({
    description:
      'El precio no calza (más de 3 veces el de antes, menos de un tercio, o un margen de más de 300 %) y quien lo escribió dijo que sí. Sin esto, ese precio contesta PRECIO_FUERA_DE_RANGO',
  })
  @IsOptional()
  @IsBoolean()
  confirmarPrecio?: boolean;
}
