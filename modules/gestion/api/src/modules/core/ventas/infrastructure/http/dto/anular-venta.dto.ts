import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';

/**
 * Anular una venta. El borrador no necesita nada. La venta que el SII rechazó
 * pide cómo se devuelve la plata y, si quien anula no es administrador, la
 * clave de uno.
 */
export class AnularVentaDto {
  @ApiPropertyOptional({ enum: ['efectivo', 'tarjeta', 'a_favor'], example: 'efectivo' })
  @IsOptional()
  @IsIn(['efectivo', 'tarjeta', 'a_favor'], { message: 'La devolución es en efectivo, a la tarjeta o como saldo a favor' })
  formaDevolucion?: 'efectivo' | 'tarjeta' | 'a_favor';

  @ApiPropertyOptional({ description: 'La clave de un administrador, si quien anula no lo es' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  clave?: string;
}
