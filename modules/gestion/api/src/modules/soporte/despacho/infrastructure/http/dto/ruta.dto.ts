import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayNotEmpty, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Min, MinLength, ValidateNested } from 'class-validator';

export class ArmarRutaDto {
  @ApiProperty({ example: 'Zona sur · camión 1' })
  @IsString()
  @MinLength(1)
  nombre!: string;

  @ApiProperty({ example: '2026-08-02' })
  @IsDateString()
  fecha!: string;

  @ApiPropertyOptional({ example: 'a3f1...', nullable: true })
  @IsOptional()
  @IsString()
  repartidorId?: string | null;

  @ApiProperty({ type: [String], description: 'Los pedidos, EN EL ORDEN en que se van a entregar' })
  @IsArray()
  @ArrayNotEmpty()
  // Un id con otra forma no es de ningún pedido: se rechaza acá y no como
  // error interno de la base.
  @IsUUID('all', { each: true })
  pedidoIds!: string[];
}

export class DevolucionDto {
  @ApiProperty({ example: 'a3f1...' })
  @IsString()
  @MinLength(1)
  productoId!: string;

  @ApiProperty({ example: 30, description: 'Cuántas unidades NO se quedó el cliente' })
  @IsNumber()
  @Min(0.001)
  cantidad!: number;
}

export class MarcarParadaDto {
  @ApiProperty({ enum: ['entregada', 'no_estaba', 'rechazo', 'por_entregar'] })
  @IsIn(['entregada', 'no_estaba', 'rechazo', 'por_entregar'])
  estado!: 'entregada' | 'no_estaba' | 'rechazo' | 'por_entregar';

  @ApiPropertyOptional({ example: 'Dejó dicho que pasemos mañana' })
  @IsOptional()
  @IsString()
  notas?: string;

  @ApiPropertyOptional({
    example: 36000,
    description: 'Lo que cobró en la puerta. Sin esto, la entrega quedó fiada',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  cobrado?: number;

  @ApiPropertyOptional({
    enum: ['efectivo', 'transferencia', 'cheque', 'debito', 'credito'],
    description: 'Con qué le pagaron: es lo que hace que la rendición se cuente contra el cajón',
  })
  @IsOptional()
  @IsString()
  medioPago?: string;

  @ApiPropertyOptional({ example: 12, description: 'Cajones o sifones que le dejó ahí' })
  @IsOptional()
  @IsInt()
  @Min(0)
  envasesDejados?: number;

  @ApiPropertyOptional({ example: 8, description: 'Vacíos que trajo de vuelta de ese cliente' })
  @IsOptional()
  @IsInt()
  @Min(0)
  envasesRecuperados?: number;

  @ApiPropertyOptional({
    type: [DevolucionDto],
    description: 'Lo que el cliente NO se quedó. Se descuenta de lo que se le factura',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DevolucionDto)
  devoluciones?: DevolucionDto[];
}

export class CerrarRutaDto {
  @ApiPropertyOptional({
    example: true,
    description:
      'Lo devuelto se PIERDE en vez de volver a la góndola. Es el caso del pan: lo que vuelve de ' +
      'un almacén ya es de ayer y casi nunca se revende',
  })
  @IsOptional()
  @IsBoolean()
  devolucionAMerma?: boolean;

  @ApiPropertyOptional({
    example: 'c1c2...',
    description: 'La caja que recibe la plata de la rendición. Sin esto no entra a ninguna',
  })
  @IsOptional()
  @IsString()
  cuentaId?: string;
}
