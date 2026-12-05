import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsNumber, IsOptional, IsPositive, IsString, Min, MinLength } from 'class-validator';
import { CantidadDelRenglon } from './cantidad-del-renglon';

/**
 * Cambios parciales sobre un renglón de un borrador: todos los campos son
 * opcionales; solo se aplica lo que venga (RN-06, solo en borrador).
 */
export class ActualizarLineaDto {
  @ApiPropertyOptional({ example: 'Tomate perita (caja)' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  descripcion?: string;

  @ApiPropertyOptional({ example: 2, description: 'Cantidad desde 0,001 y con hasta 3 decimales (ej. 1,5 kg)' })
  @IsOptional()
  @IsNumber()
  @IsPositive()
  @CantidadDelRenglon()
  cantidad?: number;

  @ApiPropertyOptional({ example: 1390, description: 'Precio unitario neto sin IVA, CLP entero (≥ 0)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  precioUnitario?: number;

  @ApiPropertyOptional({ enum: ['19', '0'], example: '19', description: "IVA: '19' o '0' (exento)" })
  @IsOptional()
  @IsIn(['19', '0'])
  tasaIva?: string;

  @ApiPropertyOptional({ example: 'kg', description: 'Unidad de medida (ej: UN, kg, L)' })
  @IsOptional()
  @IsString()
  unidadMedida?: string;
}
