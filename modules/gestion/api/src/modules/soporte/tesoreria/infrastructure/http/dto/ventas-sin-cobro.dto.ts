import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNotEmpty, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

/** Cobrar ahora una venta que quedó sin cobro: con qué medio, y la clave del intento. */
export class CobrarVentaSinCobroDto {
  @ApiProperty({ enum: ['efectivo', 'debito', 'credito', 'transferencia', 'cheque'], example: 'efectivo' })
  @IsIn(['efectivo', 'debito', 'credito', 'transferencia', 'cheque'])
  medioPago!: string;

  @ApiProperty({
    example: '3a7c1e90-0000-4000-8000-0000000000aa',
    description: 'La clave de ESTE intento. El reintento con la misma devuelve el mismo cobro en vez de cobrar dos veces.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  claveIdempotencia!: string;
}

/**
 * Dejar constancia de que la venta no se cobró y se anula con nota de crédito.
 * La clave es opcional en la forma para que, si falta, la respuesta diga "esa
 * no es una clave de administrador" y no un error de validación.
 */
export class AnularVentaSinCobroDto {
  @ApiPropertyOptional({ description: 'La clave de un administrador' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  clave?: string;

  @ApiProperty({ example: 'Salió dos veces: el cliente agregó un pan y se cobró en la segunda' })
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  motivo!: string;
}
