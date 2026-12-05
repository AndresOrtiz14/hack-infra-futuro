import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, Min, MinLength, ValidateIf } from 'class-validator';
import { CantidadDelRenglon } from './cantidad-del-renglon';

/**
 * Renglón del documento (venta/NC/ND). La descripción es un snapshot obligatorio
 * (RN-01), la cantidad admite decimales (kg) y el precio unitario es CLP entero
 * neto sin IVA. Se reutiliza en los tres flujos vía el DTO anidado de ítems.
 */
export class LineaVentaDto {
  @ApiPropertyOptional({
    example: '9f1c2b3a-0000-4000-8000-000000000001',
    description: 'Id del producto del catálogo; null/omitido = renglón libre',
    nullable: true,
  })
  @IsOptional()
  @IsString()
  productoId?: string | null;

  @ApiProperty({ example: 'Tomate perita', description: 'Snapshot de la descripción (obligatorio, RN-01)' })
  @IsString()
  @MinLength(1)
  descripcion!: string;

  @ApiProperty({ example: 1.5, description: 'Cantidad desde 0,001 y con hasta 3 decimales (ej. 1,5 kg)' })
  @IsNumber()
  @IsPositive()
  @CantidadDelRenglon()
  cantidad!: number;

  @ApiPropertyOptional({
    example: 1290,
    description: 'Precio unitario NETO sin IVA, CLP entero (≥ 0). Obligatorio si no viene precioUnitarioBruto',
  })
  @ValidateIf((o: LineaVentaDto) => o.precioUnitarioBruto === undefined)
  @IsInt()
  @Min(0)
  precioUnitario?: number;

  @ApiPropertyOptional({
    example: 2490,
    description:
      'Precio unitario FINAL (IVA incluido), CLP entero (≥ 0). El total cobrado reproduce exacto el precio de góndola; tiene prioridad sobre precioUnitario',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  precioUnitarioBruto?: number;

  @ApiProperty({ enum: ['19', '0'], example: '19', description: "IVA: '19' o '0' (exento)" })
  @IsIn(['19', '0'])
  tasaIva!: string;

  @ApiPropertyOptional({
    example: 500,
    description:
      'Rebaja en pesos sobre la línea completa, CON IVA incluido (igual que precioUnitarioBruto). Requiere precio bruto y no puede superar el total de la línea.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  descuento?: number;

  @ApiPropertyOptional({
    example: 4,
    description:
      'La parte de `descuento` que es redondeo del precio (el six-pack de $5.990 son 6 a $999 y sobran $4), en pesos con IVA. Va incluida en `descuento` y no puede pasarlo. NO es rebaja a mano: no cuenta para el tope del descuento ni le quita la promoción.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  redondeo?: number;

  @ApiPropertyOptional({ example: 'kg', description: 'Unidad de medida (ej: UN, kg, L)' })
  @IsOptional()
  @IsString()
  unidadMedida?: string;

  @ApiPropertyOptional({
    example: true,
    description:
      'El renglón es la garantía de un envase retornable (el casco). Va sin IVA aunque traiga tasa 19 (Art. 28 inc. 3 del Reglamento del DL 825).',
  })
  @IsOptional()
  @IsBoolean()
  garantiaEnvase?: boolean;
}
