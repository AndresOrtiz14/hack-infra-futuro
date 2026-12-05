import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsISO8601, IsNumber, IsOptional, Min } from 'class-validator';

export class AnotarVencimientoDto {
  @ApiProperty({ example: 12, description: 'Cuánto llegó de ese lote' })
  @IsNumber()
  @Min(0.001)
  cantidad!: number;

  @ApiProperty({ example: '2026-08-14', description: 'El día hasta el que sirve' })
  @IsISO8601()
  fecha!: string;
}

export class DarDeBajaVencimientoDto {
  @ApiPropertyOptional({
    example: 8,
    description: 'Cuánto se tira. Sin esto se tira todo lo del lote',
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  cantidad?: number;
}
