import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDate, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min, MinLength } from 'class-validator';
import { FechaSinHora } from '@shared/infrastructure/nest/fecha-sin-hora.transform';

export class RegistrarGastoDto {
  @ApiProperty({ example: 'a3f1c2e4-...', description: 'Id de la categoría de gasto' })
  @IsString()
  @MinLength(1)
  categoriaId!: string;

  @ApiProperty({ example: 'Combustible camioneta' })
  @IsString()
  @MinLength(1)
  descripcion!: string;

  @ApiProperty({ example: 45000, description: 'Monto en CLP (entero, > 0)' })
  @IsInt()
  @Min(0)
  monto!: number;

  @ApiProperty({ example: '2026-07-10T00:00:00.000Z', description: 'Fecha del gasto' })
  @IsDate()
  @FechaSinHora()
  fecha!: Date;

  @ApiProperty({ example: 'b7e2...', description: 'Id de la cuenta de tesorería con que se pagó' })
  @IsString()
  @MinLength(1)
  cuentaId!: string;

  @ApiProperty({
    enum: ['efectivo', 'transferencia', 'tarjeta', 'cheque'],
    example: 'efectivo',
    description: 'Medio de pago',
  })
  @IsString()
  @MinLength(1)
  medioPago!: string;

  @ApiPropertyOptional({
    description:
      'Clave del intento: la misma clave dos veces es UN gasto (el reintento cuando se corta la señal)',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  claveIdempotencia?: string;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'Solo desde "Todos los locales" y pagando con una cuenta del negocio (banco, billetera): ' +
      'el local al que va el gasto. Sin él, o en null, es un gasto General del negocio. ' +
      'Parado en un local se ignora, y pagando con una caja manda el local de esa caja.',
  })
  @IsOptional()
  @IsUUID()
  sucursalId?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    example: 7185,
    description:
      'Si el gasto trae factura, el IVA que dice la factura (incluido en monto). Sin él o en null, sin factura: ' +
      'Lo que quedó resta el gasto entero',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  ivaFactura?: number | null;
}
