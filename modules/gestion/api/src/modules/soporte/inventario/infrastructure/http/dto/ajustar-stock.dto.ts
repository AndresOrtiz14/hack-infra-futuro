import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNumber, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';

export class AjustarStockDto {
  @ApiProperty({ example: 15.25, description: 'Cantidad física contada (el ledger registra el delta)' })
  @IsNumber()
  @Min(0)
  cantidadNueva!: number;

  @ApiPropertyOptional({ example: 'ajuste_manual', description: 'Código de motivo del ajuste (por defecto: ajuste manual)' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  motivo?: string;

  @ApiPropertyOptional({
    example: '5f0c2c6e-9c1a-4f10-8db3-2f4c9a5b7e21',
    description:
      'Identidad de ESTE conteo: un uuid que la pantalla genera al abrir el formulario y reenvía ' +
      'tal cual si reintenta. El ajuste fija la cantidad contada, así que el duplicado reconocido ' +
      'simplemente no se vuelve a aplicar',
  })
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(64)
  claveIdempotencia?: string;
}
