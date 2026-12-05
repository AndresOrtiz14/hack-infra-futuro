import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNumber,
  IsPositive,
  IsString,
  MinLength,
  MaxLength,
  IsBoolean,
  IsOptional,
} from 'class-validator';

export class RegistrarEntradaDto {
  @ApiProperty({ example: 20.5, description: 'Cantidad a ingresar (kg o unidades)' })
  @IsNumber()
  @IsPositive()
  cantidad!: number;

  @ApiProperty({ example: 'compra', description: 'Código de motivo: compra, reposicion, anulacion_venta, etc.' })
  @IsString()
  @MinLength(1)
  motivo!: string;

  @ApiPropertyOptional({
    example: true,
    description: 'La cantidad viene en BULTOS (sacos, cajas) y se convierte con la presentación del producto',
  })
  @IsOptional()
  @IsBoolean()
  enBultos?: boolean;

  @ApiPropertyOptional({
    nullable: true,
    description: 'En qué presentación del producto viene (la caja de 24): se convierte con esa',
  })
  @IsOptional()
  @IsString()
  presentacionId?: string | null;

  @ApiPropertyOptional({
    example: '5f0c2c6e-9c1a-4f10-8db3-2f4c9a5b7e21',
    description:
      'Identidad de ESTA carga: un uuid que la pantalla genera al abrir el formulario y reenvía ' +
      'tal cual si reintenta. Con ella, el doble toque con wifi malo no suma la mercadería dos veces',
  })
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(64)
  claveIdempotencia?: string;
}
