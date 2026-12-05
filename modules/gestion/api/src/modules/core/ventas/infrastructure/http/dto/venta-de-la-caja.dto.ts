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
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  NotEquals,
  ValidateNested,
} from 'class-validator';
import { LineaVentaDto } from './linea-venta.dto';

/** Un pago de la venta de la caja: el medio y lo que se imputa a la venta. */
export class PagoDeLaCajaDto {
  @ApiProperty({
    enum: ['efectivo', 'transferencia', 'debito', 'credito', 'cheque'],
    example: 'efectivo',
  })
  @IsIn(['efectivo', 'transferencia', 'debito', 'credito', 'cheque'])
  medioPago!: string;

  @ApiProperty({
    example: 1994,
    description:
      'Lo que este pago le imputa a la venta, en pesos. Los pagos suman el total EXACTO del documento; ' +
      'el redondeo del efectivo va aparte, en `redondeoEfectivo`.',
  })
  @IsInt()
  @Min(1)
  monto!: number;

  @ApiPropertyOptional({
    description: 'La cuenta que recibe la plata. Sin ella, la del medio en el local.',
  })
  @IsOptional()
  @IsUUID()
  cuentaDestinoId?: string;
}

/**
 * La venta de la caja instalada, completa: el documento, los pagos y el
 * redondeo, con las dos horas del reloj de la caja para que el servidor la
 * ubique en la hora en que de verdad se hizo.
 */
export class VentaDeLaCajaDto {
  @ApiProperty({
    example: 'caja-7f3a2b1c-0001',
    maxLength: 90,
    description:
      'La pone la caja UNA vez por venta y la repite tal cual en cada reintento. La misma clave es la ' +
      'misma venta: el reintento no crea otra, no emite otra boleta ni cobra de nuevo.',
  })
  @IsString()
  @MinLength(1)
  // 90 y no 100 como el borrador: a la clave del cobro se le agrega `:cobro:N`.
  @MaxLength(90)
  claveIdempotencia!: string;

  @ApiProperty({
    example: '2026-10-30T13:05:00.000Z',
    description: 'El reloj de la caja cuando se hizo la venta (ISO 8601).',
  })
  @Type(() => Date)
  @IsDate()
  hechaEn!: Date;

  @ApiProperty({
    example: '2026-10-30T15:05:00.000Z',
    description:
      'El reloj de la caja cuando mandó ESTE intento (ISO 8601); se vuelve a poner en cada reintento. ' +
      'Con las dos horas el servidor corrige el reloj de la caja si está atrasado o adelantado.',
  })
  @Type(() => Date)
  @IsDate()
  enviadaEn!: Date;

  @ApiProperty({ enum: ['boleta', 'factura', 'ticket'], example: 'boleta' })
  @IsIn(['boleta', 'factura', 'ticket'])
  tipoDocumento!: string;

  @ApiPropertyOptional({
    description:
      'Id del cliente. Sin él, la venta queda a nombre del Consumidor Final del negocio.',
  })
  @IsOptional()
  @IsUUID()
  clienteId?: string;

  @ApiProperty({
    type: [LineaVentaDto],
    description: 'Los renglones de la venta, iguales a los del borrador.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => LineaVentaDto)
  lineas!: LineaVentaDto[];

  @ApiPropertyOptional({
    description:
      'La autorización de un administrador para un descuento sobre el tope (POST /mostrador/autorizar-descuento).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  autorizacionDescuentoId?: string;

  @ApiPropertyOptional({
    description:
      'La autorización de un administrador para vender sin boleta (`ticket`) en un negocio que emite con ' +
      'el SII (POST /mostrador/autorizar-interno), si la caja la pidió con internet. Sin ella la venta igual ' +
      'entra, porque ya se hizo, pero queda en la bitácora y avisa a los administradores.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  autorizacionInternoId?: string;

  @ApiProperty({
    type: [PagoDeLaCajaDto],
    description:
      'Con qué se pagó. Vacío es fiado: la venta sale a crédito y no entra plata a la caja.',
  })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PagoDeLaCajaDto)
  pagos!: PagoDeLaCajaDto[];

  @ApiPropertyOptional({
    example: -4,
    description:
      'Las monedas del redondeo a $10 del efectivo: lo que le sacó (negativo) o le sumó (positivo) al ' +
      'cajón. Entre -5 y 5, distinto de 0, y solo si hay un pago en efectivo.',
  })
  @IsOptional()
  @IsInt()
  @Min(-5)
  @Max(5)
  @NotEquals(0)
  redondeoEfectivo?: number;

  @ApiPropertyOptional({
    example: 1203,
    description:
      'El folio que la caja ya imprimió en la boleta, de los que se apartó con POST /fiscal/folios/de-la-caja. ' +
      'Solo en boletas y siempre con `dispositivoId`. El documento ante el SII sale con este folio.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  folio?: number;

  @ApiPropertyOptional({
    description:
      'La caja instalada que imprimió la boleta con ese folio. En un comprobante interno (`ticket`) puede ' +
      'venir sola, para que el aviso de las ventas sin boleta diga de qué caja son.',
  })
  @IsOptional()
  @IsUUID()
  dispositivoId?: string;
}
