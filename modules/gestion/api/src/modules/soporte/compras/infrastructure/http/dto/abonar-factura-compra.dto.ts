import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDate, IsInt, IsOptional, IsString, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { FechaSinHora } from '@shared/infrastructure/nest/fecha-sin-hora.transform';
import { PagarFacturaCompraDto } from './pagar-factura-compra.dto';

/** Un pago parcial: desde qué cuenta, con qué medio y cuánto. */
export class AbonarFacturaCompraDto extends PagarFacturaCompraDto {
  @ApiProperty({ example: 300000, description: 'Cuánto se paga ahora, en pesos' })
  @IsInt()
  @Min(1)
  monto!: number;

  @ApiPropertyOptional({
    example: '5f0c2c6e-9c1a-4f10-8db3-2f4c9a5b7e21',
    description: 'Identidad de este abono: la pantalla la genera y la repite si reintenta, para no pagar dos veces',
  })
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(64)
  claveIdempotencia?: string;
}

/** La fecha de vencimiento puesta a mano. `null` la borra. */
export class CambiarVencimientoDto {
  @ApiProperty({ example: '2026-08-10', nullable: true })
  @ValidateIf((_, valor) => valor !== null)
  @IsDate()
  @FechaSinHora()
  fechaVencimiento!: Date | null;
}
