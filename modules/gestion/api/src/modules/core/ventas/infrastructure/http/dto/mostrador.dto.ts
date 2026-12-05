import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDate,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  IsUUID,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

/** Un renglón del carrito, como lo anota la bitácora. */
export class RenglonDelMostradorDto {
  @ApiProperty({ example: 'Coca-Cola 1,5 L' })
  @IsString()
  @MaxLength(200)
  descripcion!: string;

  @ApiProperty({ example: 2 })
  @IsNumber()
  @Min(0)
  cantidad!: number;

  @ApiProperty({ example: 3000, description: 'Lo que valía el renglón, en pesos' })
  @IsInt()
  @Min(0)
  total!: number;
}

/** "Vació la cuenta sin cobrarla": lo que había en el carrito. */
export class CuentaVaciadaDto {
  @ApiProperty({ type: [RenglonDelMostradorDto] })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => RenglonDelMostradorDto)
  renglones!: RenglonDelMostradorDto[];

  @ApiProperty({ example: 12500, description: 'Lo que sumaba la cuenta' })
  @IsInt()
  @Min(0)
  total!: number;

  @ApiPropertyOptional({ description: 'Clave del intento: el reintento no lo anota dos veces' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  clave?: string;
}

/** "Quitó un renglón de la cuenta". */
export class RenglonQuitadoDto extends RenglonDelMostradorDto {
  @ApiPropertyOptional({ description: 'Clave del intento: el reintento no lo anota dos veces' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  clave?: string;
}

/** Un descuento a mano sobre el tope, autorizado con la clave de un administrador. */
export class AutorizarDescuentoDto {
  @ApiProperty({ description: 'La clave de un administrador, tipeada sobre el mostrador' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  clave!: string;

  @ApiProperty({ example: 30, description: 'De cuánto es el descuento, en % de lo que vale' })
  @IsNumber()
  @Min(0)
  @Max(100)
  porcentaje!: number;

  @ApiProperty({ example: 4500, description: 'Cuánto se rebaja, en pesos' })
  @IsInt()
  @Min(0)
  monto!: number;

  @ApiProperty({ example: 'Queso mantecoso', description: 'Sobre qué: el renglón o "toda la cuenta"' })
  @IsString()
  @MaxLength(200)
  sobre!: string;
}

/** Vender sin boleta en un negocio que emite con el SII: la clave de un administrador. */
export class AutorizarInternoDto {
  @ApiProperty({ description: 'La clave de un administrador, tipeada sobre el mostrador' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  clave!: string;
}

/**
 * La venta de la caja instalada que no subió y se descarta, con la clave de un
 * administrador. Lo demás es lo que queda en la bitácora.
 */
export class VentaDescartadaDto {
  @ApiProperty({ description: 'La clave de un administrador, tipeada sobre la caja' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  clave!: string;

  @ApiProperty({ example: 'caja-7f3a2b1c-0001', description: 'La clave de la venta que se descarta' })
  @IsString()
  @MinLength(1)
  @MaxLength(90)
  claveIdempotencia!: string;

  @ApiProperty({ example: 12500, description: 'Lo que se cobró, en pesos' })
  @IsInt()
  @Min(0)
  total!: number;

  @ApiProperty({ example: '2026-11-28T13:05:00.000Z', description: 'Cuándo se hizo la venta, según la caja' })
  @Type(() => Date)
  @IsDate()
  hechaEn!: Date;

  @ApiPropertyOptional({ example: 1203, description: 'El folio con que la caja ya imprimió la boleta, si salió con uno' })
  @ValidateIf((dto: VentaDescartadaDto) => dto.folio !== undefined || dto.dispositivoId !== undefined)
  @IsInt()
  @Min(1)
  folio?: number;

  @ApiPropertyOptional({ description: 'La caja que imprimió la boleta con ese folio' })
  @ValidateIf((dto: VentaDescartadaDto) => dto.folio !== undefined || dto.dispositivoId !== undefined)
  @IsUUID()
  dispositivoId?: string;

  @ApiPropertyOptional({ description: 'Lo que dijo el servidor al rechazarla' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  problema?: string;
}
