import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDate,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class ImputacionDto {
  @ApiProperty({ example: 'a1b2c3d4-0000-0000-0000-000000000000', description: 'Id de la venta a imputar' })
  @IsString()
  ventaId!: string;

  @ApiProperty({ example: 5000, description: 'Monto imputado en CLP (entero). Debe ser mayor que $0' })
  @IsInt()
  @Min(1)
  monto!: number;

  @ApiProperty({ example: 5000, description: 'Saldo aún pendiente de esa venta en CLP (entero)' })
  @IsInt()
  @Min(0)
  saldoPendiente!: number;
}

export class RegistrarCobroDto {
  @ApiPropertyOptional({
    example: 'cobro-mostrador-7f3a...',
    description:
      'Clave de ESTE intento de cobro, generada una vez por intento y reenviada tal cual en el reintento ' +
      '(wifi caído, pantalla que quedó pensando). Dos POST con la misma clave dejan UN solo cobro y devuelven ' +
      'el mismo id. Sin ella, el reintento registra dos cobros y el cajero cierra con un faltante que no cometió.',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  claveIdempotencia?: string;

  @ApiProperty({ example: 'c1i2e3n4-0000-0000-0000-000000000000', description: 'Id del cliente' })
  @IsString()
  clienteId!: string;

  @ApiProperty({ example: '2026-07-10T00:00:00.000Z', description: 'Fecha del cobro' })
  @Type(() => Date)
  @IsDate()
  fecha!: Date;

  @ApiProperty({
    enum: ['efectivo', 'transferencia', 'debito', 'credito', 'cheque'],
    example: 'efectivo',
    description: "Medio de pago: 'efectivo', 'transferencia', 'debito', 'credito' o 'cheque'",
  })
  @IsIn(['efectivo', 'transferencia', 'debito', 'credito', 'cheque'])
  medioPago!: string;

  @ApiPropertyOptional({
    example: 'cu1e2n3t4-0000-0000-0000-000000000000',
    description:
      'Id de la cuenta que recibe la plata. Opcional: si falta, se resuelve desde la configuración de cuenta por medio de pago del local (C1). Si viene, se respeta tal cual.',
  })
  @IsOptional()
  @IsString()
  cuentaDestinoId?: string;

  @ApiProperty({ type: [ImputacionDto], description: 'Imputaciones del cobro (al menos una)' })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ImputacionDto)
  imputaciones!: ImputacionDto[];
}
