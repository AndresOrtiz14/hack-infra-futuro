import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class MarcarRemitoFacturadoDto {
  @ApiProperty({
    example: 'fac00000-0000-0000-0000-000000000000',
    description: 'Venta que factura el remito',
  })
  @IsString()
  @MinLength(1)
  ventaId!: string;
}
