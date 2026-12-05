import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, MaxLength, Min, MinLength, IsBoolean } from 'class-validator';

export class AbonarCuentaCorrienteDto {
  @ApiProperty({ example: 15000, description: 'Monto del abono manual en CLP (entero), > 0' })
  @IsInt()
  @Min(1)
  monto!: number;

  @ApiPropertyOptional({
    example: 'ajuste-caja-2026-07-19',
    description:
      'Referencia del abono manual (recibo, nota interna). Si se omite, se genera un id nuevo. ' +
      'Repetir la misma referencia no vuelve a aplicar el abono (idempotencia).',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  referenciaId?: string;

  @ApiPropertyOptional({
    description: 'La clave de un administrador, tipeada de nuevo. Lo que autoriza es la clave, no la sesión.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  clave?: string;
}

export class CobrarLaLibretaDto {
  @ApiProperty({ example: 20000, description: 'Lo que el cliente está pagando, en CLP' })
  @IsInt()
  @Min(1)
  monto!: number;

  @ApiPropertyOptional({
    example: 'c1c2...',
    description:
      'A qué cuenta entra la plata. Sin esto solo baja la deuda, para abonos que no son plata (un ajuste, un perdón de deuda)',
  })
  @IsOptional()
  @IsString()
  cuentaId?: string;

  @ApiPropertyOptional({ enum: ['efectivo', 'transferencia', 'debito', 'credito', 'cheque'] })
  @IsOptional()
  @IsString()
  medioPago?: string;

  @ApiPropertyOptional({
    example: 'pago-fiado-7f3a...',
    description:
      'Clave de ESTE intento de pago, generada una vez al abrir el formulario y reenviada tal cual en el reintento. ' +
      'Dos llamadas con la misma clave son el mismo pago: la segunda no baja la deuda ni acredita la caja de nuevo. ' +
      'Sin ella, el doble toque del cajero duplica el pago en los dos lados.',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  claveIdempotencia?: string;

  @ApiPropertyOptional({
    description:
      'La clave de un administrador. Solo hace falta cuando la plata NO entra a la caja (sin medio ni cuenta): ' +
      'bajar una deuda sin que entre plata es perdonarla.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  clave?: string;

  @ApiPropertyOptional({
    description:
      'Paga más de lo que debe y quien lo anota dijo que sí: lo que sobra le queda a favor. Sin esto, un pago mayor que la deuda contesta PAGO_MAYOR_QUE_LA_DEUDA',
  })
  @IsOptional()
  @IsBoolean()
  aceptaSaldoAFavor?: boolean;
}

export class CargoManualDto {
  @ApiProperty({ example: 45000, description: 'Lo que ya te debía de antes, en CLP' })
  @IsInt()
  @Min(1)
  monto!: number;

  @ApiPropertyOptional({
    example: 'Deuda del cuaderno al 1 de agosto',
    description: 'Para qué es el cargo. Queda en el kardex del cliente',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  concepto?: string;

  @ApiPropertyOptional({
    example: 'carga-cuaderno-7f3a...',
    description:
      'Clave de ESTE cargo, generada una vez por intento y reenviada tal cual en el reintento. ' +
      'Repetir la misma clave no vuelve a cargar la deuda: sin ella, el doble toque al estrenar el sistema ' +
      'deja al vecino debiendo el doble desde el día uno, sin documento con qué cruzarlo.',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  claveIdempotencia?: string;

  @ApiPropertyOptional({
    description: 'La clave de un administrador, tipeada de nuevo. Lo que autoriza es la clave, no la sesión.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  clave?: string;
}

/** Anular un pago de fiado mal anotado (03-11-2026). Pide la clave de un admin. */
export class AnularPagoDeFiadoDto {
  @ApiProperty({ example: 'fiado:pago-fiado-7f3a', description: 'La referencia del pago, tal como viene en la cuenta del cliente' })
  @IsString()
  @MinLength(1)
  @MaxLength(140)
  referenciaId!: string;

  @ApiPropertyOptional({ description: 'La clave de un administrador' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  clave?: string;
}
