import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CrearServicioDeTercerosDto {
  @ApiProperty({ example: 'Recarga Entel' })
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  nombre!: string;

  @ApiProperty({ enum: ['porcentaje', 'fijo'] })
  @IsIn(['porcentaje', 'fijo'])
  tipoComision!: 'porcentaje' | 'fijo';

  @ApiProperty({ example: 5, description: 'El porcentaje, o los pesos fijos de comisión' })
  @IsNumber()
  @Min(0)
  valor!: number;
}

export class CambiarEstadoServicioDto {
  @ApiProperty({ example: false })
  @IsBoolean()
  activo!: boolean;
}

export class RegistrarOperacionDeServicioDto {
  @ApiProperty({ example: 5000, description: 'Lo que el cliente dejó sobre el mostrador' })
  @IsInt()
  @Min(1)
  recibido!: number;

  @ApiPropertyOptional({
    example: 250,
    description: 'Lo que se queda el negocio. Sin esto se calcula con la comisión del servicio',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  comision?: number;

  @ApiPropertyOptional({ example: '912345678', description: 'El teléfono, el número de cuenta' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  referencia?: string;

  @ApiProperty({ example: 'c1c2...', description: 'La caja que recibe la plata' })
  @IsString()
  @MinLength(1)
  cuentaId!: string;

  @ApiProperty({ enum: ['efectivo', 'transferencia', 'debito', 'credito'] })
  @IsString()
  @MinLength(1)
  medioPago!: string;

  @ApiPropertyOptional({
    description: 'Clave del intento: la misma clave dos veces es UNA recarga',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  claveIdempotencia?: string;
}

export class CorregirServicioDeTercerosDto {
  @ApiPropertyOptional({ example: 'Recarga Entel' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  nombre?: string;

  @ApiPropertyOptional({ enum: ['porcentaje', 'fijo'] })
  @IsOptional()
  @IsIn(['porcentaje', 'fijo'])
  tipoComision?: 'porcentaje' | 'fijo';

  @ApiPropertyOptional({ example: 5, description: 'El porcentaje, o los pesos fijos de comisión' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  valor?: number;
}

export class AnularOperacionDeServicioDto {
  @ApiProperty({ example: 'Se anotó 100.000 en vez de 10.000' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  motivo!: string;

  @ApiProperty({ description: 'La clave de un administrador' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  clave!: string;
}

export class PagoACompaniaDto {
  @ApiProperty({ example: 45000, description: 'Lo que se le pagó a la compañía' })
  @IsInt()
  @Min(1)
  monto!: number;

  @ApiProperty({ example: 'c1c2...', description: 'De qué cuenta salió la plata' })
  @IsString()
  @MinLength(1)
  cuentaId!: string;

  @ApiPropertyOptional({ enum: ['efectivo', 'transferencia', 'debito', 'credito'] })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  medioPago?: string;

  @ApiPropertyOptional({ description: 'Clave del intento: la misma clave dos veces es UN pago' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  claveIdempotencia?: string;

  @ApiPropertyOptional({ description: 'Clave de un administrador: solo para pagar más de lo que se le debe a la compañía' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  clave?: string;

  @ApiPropertyOptional({ description: 'Por qué se paga más de lo que se debe; va a la bitácora' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  motivo?: string;
}
