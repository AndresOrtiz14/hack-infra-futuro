import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayNotEmpty, IsArray, IsDateString, IsOptional, IsString, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { ItemRemitoDto } from './item-remito.dto';

export class TomarPedidoDto {
  @ApiProperty({ example: 'a3f1...' })
  @IsString()
  @MinLength(1)
  clienteId!: string;

  @ApiProperty({ example: '2026-08-02', description: 'El día en que se entrega' })
  @IsDateString()
  fechaEntrega!: string;

  @ApiPropertyOptional({ example: 'Dejar en la puerta de atrás' })
  @IsOptional()
  @IsString()
  notas?: string;

  @ApiPropertyOptional({
    example: 'Los Aromos 1234, depto 302',
    description: 'A dónde se lleva, cuando no es la dirección de la ficha del cliente',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  direccionEntrega?: string;

  @ApiPropertyOptional({
    example: '+56912345678',
    description: 'El teléfono al que se llama si nadie abre',
  })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  telefonoContacto?: string;

  @ApiProperty({ type: [ItemRemitoDto], description: 'Lo que pidió (al menos una línea)' })
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => ItemRemitoDto)
  items!: ItemRemitoDto[];
}

export class DespacharPedidoDto {
  @ApiProperty({ example: 'u1u2...', description: 'Quién lo lleva' })
  @IsString()
  @MinLength(1)
  repartidorId!: string;
}

export class EntregarPedidoDto {
  @ApiPropertyOptional({
    example: 'b7e2...',
    description:
      'La venta o guía que respalda la entrega. Sin esto, es la entrega que retira el cliente ' +
      'en el mostrador y la boleta sale de Vender',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  documentoId?: string;
}
