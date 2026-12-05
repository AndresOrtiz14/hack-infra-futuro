import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, Min } from 'class-validator';

/** RN-05: nuevo costo del producto (CLP entero, ≥ 0); se omite (null) para dejarlo sin definir. */
export class ActualizarCostoProductoDto {
  @ApiPropertyOptional({ example: 1200, description: 'Nuevo costo en CLP (entero); se omite para quitarlo' })
  @IsOptional()
  @IsInt()
  @Min(0)
  costo?: number;
}
