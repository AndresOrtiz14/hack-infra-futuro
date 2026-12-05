import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsUUID } from 'class-validator';

/**
 * §13.3: la pantalla manda QUÉ cobrar, no CUÁNTO. El monto lo lee el servidor
 * de la venta en borrador.
 */
export class IniciarCobroPosDto {
  @ApiProperty({
    example: '7f000000-0000-4000-8000-000000000001',
    description: 'Id del cobro, generado por la pantalla (uuid). Un reintento con el mismo id es el mismo cobro',
  })
  @IsUUID()
  id!: string;

  @ApiProperty({ example: '7f000000-0000-4000-8000-00000000000a', description: 'La venta en borrador que se cobra' })
  @IsUUID()
  ventaId!: string;

  @ApiProperty({ example: '7f000000-0000-4000-8000-0000000000c1', description: 'La máquina de este equipo' })
  @IsUUID()
  terminalId!: string;

  @ApiPropertyOptional({
    enum: ['credito', 'debito'],
    description: 'Preferencia de la caja, si la hay. Sin ella elige el cliente en la máquina',
  })
  @IsOptional()
  @IsIn(['credito', 'debito'])
  medioPago?: string;
}

export class CobrosAbiertosQueryDto {
  @ApiProperty({ example: '7f000000-0000-4000-8000-0000000000c1', description: 'La máquina de este equipo' })
  @IsUUID()
  terminalId!: string;
}
