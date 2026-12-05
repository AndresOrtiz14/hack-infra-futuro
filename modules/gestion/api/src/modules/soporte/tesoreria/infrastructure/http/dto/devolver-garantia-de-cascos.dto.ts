import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

/** Devolver la garantía de los cascos que trajo un cliente sin comprar (#31). */
export class DevolverGarantiaDeCascosDto {
  @ApiProperty({ example: 'a3f1...', description: 'El producto del casco: su envase dice cuánto se devuelve por cada uno' })
  @IsString()
  @MinLength(1)
  productoId!: string;

  @ApiProperty({ example: 6, description: 'Cuántos cascos trajo' })
  @IsInt()
  @Min(1)
  @Max(999)
  cantidad!: number;

  @ApiPropertyOptional({ description: 'Dos llamadas con la misma clave son UNA sola devolución' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  claveDeDevolucion?: string;
}
