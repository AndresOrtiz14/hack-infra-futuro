import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  MinLength,
  ValidateNested,
  IsDateString,
} from 'class-validator';
import { Type } from 'class-transformer';

/** El archivo XML del proveedor, tal cual está en el disco, en base64. */
export class LeerFacturaDesdeXmlDto {
  @ApiProperty({
    description:
      'El XML de la factura en base64, sin tocar: los DTE vienen en ISO-8859-1 y el servidor lo decodifica con la codificación que declara',
  })
  @IsString()
  @MinLength(1)
  archivo!: string;
}

/** Lo que la persona decidió de un renglón al revisar la factura. */
export class RenglonConfirmadoDto {
  @ApiProperty({ example: 1, description: 'El número del renglón en la factura (NroLinDet)' })
  @IsInt()
  @Min(1)
  numero!: number;

  @ApiPropertyOptional({ example: 'prod-123', description: 'El producto tuyo que es. Obligatorio salvo que se omita' })
  @IsOptional()
  @IsString()
  productoId?: string | null;

  @ApiPropertyOptional({ description: 'No es mercadería (flete, servicio): no entra al stock' })
  @IsOptional()
  @IsBoolean()
  omitir?: boolean;

  @ApiPropertyOptional({ description: 'La cantidad viene en bultos y no en la unidad de venta' })
  @IsOptional()
  @IsBoolean()
  enBultos?: boolean;

  @ApiPropertyOptional({ nullable: true, description: 'En qué presentación del producto viene (la caja de 24)' })
  @IsOptional()
  @IsString()
  presentacionId?: string | null;

  @ApiPropertyOptional({ description: 'Lo que se tiró al abrir la caja, en unidades de venta' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  descartado?: number;

  @ApiPropertyOptional({
    description:
      'Guardar en la ficha del producto el impuesto a las bebidas que trae este renglón, si no tiene ' +
      'ninguno. El código sale del XML; lo que ya tiene la ficha no se pisa',
  })
  @IsOptional()
  @IsBoolean()
  guardarIla?: boolean;
}

/**
 * Confirmar una factura del archivo. Solo viaja qué producto es cada renglón:
 * los montos se vuelven a leer del XML en el servidor.
 */
export class CargarFacturaDesdeXmlDto extends LeerFacturaDesdeXmlDto {
  @ApiProperty({ example: 33 })
  @IsInt()
  tipoDte!: number;

  @ApiProperty({ example: 4521 })
  @IsInt()
  @Min(1)
  folio!: number;

  @ApiProperty({ example: '76123456-0' })
  @IsString()
  @MinLength(3)
  rutEmisor!: string;

  @ApiProperty({ type: [RenglonConfirmadoDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RenglonConfirmadoDto)
  renglones!: RenglonConfirmadoDto[];

  @ApiPropertyOptional({
    example: '2026-11-02',
    description: 'Hasta cuándo hay para pagarla, si se corrigió en pantalla. Sin esto vale la del XML',
  })
  @IsOptional()
  @IsDateString()
  fechaVencimiento?: string;

  @ApiPropertyOptional({
    description: 'Solo la nota de crédito: la mercadería volvió al proveedor (sale del stock). Sin esto, lo que dice su referencia',
  })
  @IsOptional()
  @IsBoolean()
  devuelveMercaderia?: boolean;
}
