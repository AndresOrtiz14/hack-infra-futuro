import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsNumber, IsOptional, IsPositive, IsString, Min, MinLength } from 'class-validator';

/** Ítem de un remito: admite texto libre y precio unitario opcional (sin valorizar). */
export class ItemRemitoDto {
  @ApiPropertyOptional({
    example: 'a1b2c3d4-0000-0000-0000-000000000000',
    description: 'Referencia opcional al producto del catálogo (el remito admite texto libre)',
  })
  @IsOptional()
  @IsString()
  productoId?: string;

  @ApiProperty({ example: 'Cerveza Cristal 1L' })
  @IsString()
  @MinLength(1)
  descripcion!: string;

  @ApiProperty({ example: 12, description: 'Cantidad despachada (mayor a cero)' })
  @IsNumber()
  @IsPositive()
  cantidad!: number;

  @ApiPropertyOptional({
    example: 2490,
    description: 'Precio unitario neto en CLP (entero); se omite para dejar el ítem sin valorizar',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  precioUnitario?: number;
}
