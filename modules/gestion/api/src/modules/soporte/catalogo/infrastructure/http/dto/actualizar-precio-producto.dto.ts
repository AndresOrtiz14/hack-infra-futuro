import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, Min, IsBoolean, IsOptional } from 'class-validator';

/** RN-08: nuevo precio base del producto (CLP entero, ≥ 0). */
export class ActualizarPrecioProductoDto {
  @ApiProperty({ example: 2590, description: 'Nuevo precio en CLP (entero)' })
  @IsInt()
  @Min(0)
  precio!: number;

  @ApiPropertyOptional({
    description:
      'El precio no calza (más de 3 veces el de antes, menos de un tercio, o un margen de más de 300 %) y quien lo escribió dijo que sí. Sin esto, ese precio contesta PRECIO_FUERA_DE_RANGO',
  })
  @IsOptional()
  @IsBoolean()
  confirmarPrecio?: boolean;
}
