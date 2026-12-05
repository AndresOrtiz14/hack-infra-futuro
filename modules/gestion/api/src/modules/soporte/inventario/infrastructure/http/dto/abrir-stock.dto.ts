import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNumber, IsOptional, IsString, Min } from 'class-validator';

export class AbrirStockDto {
  @ApiProperty({ example: 'a1b2c3d4-0000-0000-0000-000000000000', description: 'ID del producto del catálogo' })
  @IsString()
  productoId!: string;

  @ApiPropertyOptional({ example: 12.5, description: 'Cantidad inicial en la ficha (kg o unidades). Entra como movimiento inicial.' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  cantidadInicial?: number;

  @ApiPropertyOptional({ example: 5, description: 'Stock mínimo para la alerta de reposición' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  stockMinimo?: number;
}
