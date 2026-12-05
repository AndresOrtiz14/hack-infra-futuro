import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class AplicarMovimientoCuentaDto {
  @ApiProperty({
    example: -1500,
    description: 'Delta en CLP (entero). Positivo suma (ingreso), negativo resta (egreso). Distinto de $0',
  })
  @IsInt()
  delta!: number;

  @ApiProperty({ example: 'Retiro de caja', maxLength: 200 })
  @IsString()
  @MinLength(1)
  // La columna es varchar(200): sin este tope, un concepto más largo revienta
  // en la base (22001) y sale como 500 en vez de un 400 que se entiende.
  @MaxLength(200)
  concepto!: string;

  @ApiPropertyOptional({
    example: 'efectivo',
    description: 'Con qué medio entró o salió. Sin esto el arqueo lo manda a "otros"',
  })
  @IsOptional()
  @IsString()
  medioPago?: string;

  @ApiPropertyOptional({
    example: 'redondeo:a3f1...',
    description: 'Identifica el movimiento: dos llamadas con la misma referencia son una sola',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  referenciaId?: string;
}
