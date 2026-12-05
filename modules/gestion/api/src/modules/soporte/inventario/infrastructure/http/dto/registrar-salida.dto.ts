import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNumber, IsOptional, IsPositive, IsString, MaxLength, MinLength } from 'class-validator';
import { CAUSAS_DE_LA_SALIDA, type CausaDeLaSalida } from '../../../domain/movimiento-a-mano';

export class RegistrarSalidaDto {
  @ApiProperty({ example: 8, description: 'Cantidad a descontar (kg o unidades)' })
  @IsNumber()
  @IsPositive()
  cantidad!: number;

  @ApiProperty({ example: 'merma', description: 'Código de motivo: merma o ajuste_manual (venta, solo integraciones de antes)' })
  @IsString()
  @MinLength(1)
  motivo!: string;

  @ApiPropertyOptional({
    enum: CAUSAS_DE_LA_SALIDA,
    example: 'roto',
    description: 'Por qué salió: se venció, se rompió, robo, consumo del local u otro. Queda en la bitácora',
  })
  @IsOptional()
  @IsIn(CAUSAS_DE_LA_SALIDA)
  causa?: CausaDeLaSalida;

  @ApiPropertyOptional({
    example: '5f0c2c6e-9c1a-4f10-8db3-2f4c9a5b7e21',
    description:
      'Identidad de ESTA merma o salida: un uuid que la pantalla genera al abrir el formulario y ' +
      'reenvía tal cual si reintenta. Con ella, el doble toque no descuenta los 5 kg dos veces — y ' +
      'la pérdida del mes no se inventa sola',
  })
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(64)
  claveIdempotencia?: string;
}
