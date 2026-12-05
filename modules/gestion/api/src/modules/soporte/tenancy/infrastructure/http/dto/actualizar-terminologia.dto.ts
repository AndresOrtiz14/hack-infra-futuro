import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MinLength } from 'class-validator';

/**
 * Cambios parciales de la terminología que ve el usuario (Capa 4). Cada término
 * es opcional; el dominio rechaza dejar cualquiera vacío.
 */
export class ActualizarTerminologiaDto {
  @ApiPropertyOptional({ example: 'Trago' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  terminoProducto?: string;

  @ApiPropertyOptional({ example: 'Unidad' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  terminoUnidad?: string;

  @ApiPropertyOptional({ example: 'Cliente' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  terminoCliente?: string;

  @ApiPropertyOptional({ example: 'Venta' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  terminoVenta?: string;

  @ApiPropertyOptional({ example: 'Guía' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  terminoRemito?: string;
}
