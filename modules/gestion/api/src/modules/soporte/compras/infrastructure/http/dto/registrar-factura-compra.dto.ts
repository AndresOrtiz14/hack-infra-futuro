import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsDate,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { FechaSinHora } from '@shared/infrastructure/nest/fecha-sin-hora.transform';
import { CODIGOS_ILA, type CodigoIla } from '@shared/domain/impuesto-a-las-bebidas';

/** Renglón de la factura de compra: descripción, cantidad y precio neto. */
export class ArticuloCompraDto {
  @ApiProperty({ example: 'prod-123' })
  @IsString()
  @MinLength(1)
  productoId!: string;

  @ApiProperty({
    example: 'QUESO GAUDA LAMINADO X 1KG',
    description:
      'Cómo viene escrito el artículo en la factura del proveedor. Con esto el sistema aprende ' +
      'a proponer solo el producto la próxima vez que ese proveedor facture lo mismo',
  })
  @IsString()
  @MinLength(1)
  // La columna es varchar(255) y hasta acá no había tope: desde que la pantalla
  // deja escribir el texto del proveedor tal cual, un renglón largo reventaría
  // en Postgres en vez de avisar en la validación.
  @MaxLength(255)
  descripcion!: string;

  @ApiProperty({ example: 10, description: 'Cantidad; admite decimales (kg), siempre > 0' })
  @IsNumber()
  @IsPositive()
  cantidad!: number;

  @ApiProperty({ example: 3500, description: 'Precio unitario neto en CLP (entero)' })
  @IsInt()
  @Min(0)
  precioUnitario!: number;

  @ApiProperty({ enum: ['19', '0'], example: '19', description: "IVA: '19' o '0' (exento)" })
  @IsIn(['19', '0'])
  tasaIva!: string;

  @ApiPropertyOptional({
    example: 2,
    description: 'Cuánto de este renglón se tiró al abrir el cajón. Se paga igual y sale como merma',
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  descartado?: number;

  @ApiPropertyOptional({
    example: true,
    description:
      'La cantidad está en bultos ("2 sacos de 25 kg"), no en la unidad de venta. El servidor ' +
      'hace la conversión con la presentación del producto. Lo descartado va siempre en unidades',
  })
  @IsOptional()
  @IsBoolean()
  enBultos?: boolean;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'En qué presentación del producto viene (la caja de 24, el saco). El servidor convierte con esa. ' +
      'Implica que la cantidad no está en unidades sueltas',
  })
  @IsOptional()
  @IsString()
  presentacionId?: string | null;

  @ApiPropertyOptional({
    enum: CODIGOS_ILA,
    nullable: true,
    example: '24',
    description:
      'El impuesto a las bebidas que paga el producto, con el código del SII. El servidor calcula el ' +
      'monto sobre la suma de los renglones de cada código y lo suma al costo. Solo en factura',
  })
  @IsOptional()
  @IsIn(CODIGOS_ILA)
  codigoIla?: CodigoIla | null;
}

/** El total de un código de impuesto a las bebidas, corregido para que calce con el papel. */
export class CorreccionIlaDto {
  @ApiProperty({ enum: CODIGOS_ILA, example: '24' })
  @IsIn(CODIGOS_ILA)
  codigo!: CodigoIla;

  @ApiProperty({ example: 3151, description: 'Lo que dice la factura para ese código, en CLP' })
  @IsInt()
  @Min(0)
  monto!: number;
}

export class RegistrarFacturaCompraDto {
  @ApiPropertyOptional({
    example: 'compra-7f3a...',
    description:
      'Clave de ESTE intento de compra, generada una vez por intento y reenviada tal cual en el reintento. ' +
      'Dos POST con la misma clave dejan UNA compra y devuelven el mismo id. Sin ella, el reintento de una ' +
      'compra sin número la carga dos veces.',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  claveIdempotencia?: string;

  @ApiProperty({ example: 'a3f1...', description: 'Id del proveedor' })
  @IsString()
  @MinLength(1)
  proveedorId!: string;

  @ApiProperty({ example: '2026-07-10T00:00:00.000Z', description: 'Fecha del documento' })
  @IsDate()
  @FechaSinHora()
  fecha!: Date;

  @ApiPropertyOptional({ example: '2026-08-10', description: 'Hasta cuándo hay para pagarla (opcional)' })
  @IsOptional()
  @IsDate()
  @FechaSinHora()
  fechaVencimiento?: Date;

  @ApiPropertyOptional({
    example: 'F-000123',
    description: 'Folio del documento del proveedor. Obligatorio solo si es factura',
  })
  @IsOptional()
  @IsString()
  numeroDocumento?: string;

  @ApiPropertyOptional({
    enum: ['factura', 'boleta', 'sin_documento', 'nota_credito'],
    default: 'factura',
    description:
      'Con qué papel llegó. Solo la factura da crédito fiscal: boleta y sin documento entran como costo entero. ' +
      'La nota de crédito rebaja la factura que corrige',
  })
  @IsOptional()
  @IsIn(['factura', 'boleta', 'sin_documento', 'nota_credito'])
  tipoDocumento?: string;

  @ApiPropertyOptional({ example: 'b7e2...', description: 'Solo la nota de crédito: la factura que corrige' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  facturaReferenciaId?: string;

  @ApiPropertyOptional({
    description: 'Solo la nota de crédito: la mercadería volvió al proveedor y sale del stock',
  })
  @IsOptional()
  @IsBoolean()
  devuelveMercaderia?: boolean;

  @ApiProperty({ type: [ArticuloCompraDto], description: 'Renglones de la factura (al menos uno)' })
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => ArticuloCompraDto)
  items!: ArticuloCompraDto[];

  @ApiPropertyOptional({
    type: [CorreccionIlaDto],
    description:
      'El impuesto a las bebidas de un código, corregido a mano cuando el que calcula el sistema no ' +
      'calza con la factura (el proveedor redondea a su manera). Gana lo que dice el papel',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CorreccionIlaDto)
  correccionesIla?: CorreccionIlaDto[];
}
