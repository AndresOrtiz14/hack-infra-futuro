import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class CrearTerminalDto {
  @ApiPropertyOptional({
    example: '7f000000-0000-4000-8000-000000000001',
    description: 'Id puesto por la pantalla: repetir el pedido (doble clic) no crea otra máquina',
  })
  @IsOptional()
  @IsUUID()
  id?: string;

  @ApiProperty({ example: '7f000000-0000-4000-8000-0000000000c1', description: 'La conexión de la que cuelga' })
  @IsUUID()
  conexionId!: string;

  @ApiProperty({
    example: 'NEWLAND_N950__N950NCB801293324',
    description: 'El id de la máquina ante el proveedor: el de la lista en Mercado Pago, la serie en TUU',
  })
  @IsString()
  @MinLength(1)
  @MaxLength(60)
  serial!: string;

  @ApiProperty({ example: 'Caja 1', description: 'Nombre con el que la ve el cajero' })
  @IsString()
  @MaxLength(120)
  nombre!: string;

  @ApiProperty({ example: '00000000-0000-4000-8000-0000000000b1', description: 'El local donde está la máquina' })
  @IsUUID()
  sucursalId!: string;
}
