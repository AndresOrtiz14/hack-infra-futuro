import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class PagarFacturaCompraDto {
  @ApiProperty({ example: 'b7e2...', description: 'Id de la cuenta de tesorería desde la que se paga' })
  @IsString()
  @MinLength(1)
  cuentaId!: string;

  @ApiProperty({
    enum: ['efectivo', 'transferencia', 'tarjeta', 'cheque'],
    example: 'transferencia',
    description: 'Medio de pago',
  })
  @IsString()
  @MinLength(1)
  medioPago!: string;
}
