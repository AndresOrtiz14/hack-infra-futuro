import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class ItemDeEncargoDto {
  @ApiPropertyOptional({ example: 'a3f1...', description: 'Del catálogo, si es algo que ya vendes' })
  @IsOptional()
  @IsString()
  productoId?: string | null;

  @ApiProperty({ example: 'Torta de mil hojas 20 porciones' })
  @IsString()
  @MinLength(1)
  descripcion!: string;

  @ApiProperty({ example: 1 })
  @IsNumber()
  @Min(0.001)
  cantidad!: number;

  @ApiProperty({ example: 35000, description: 'Precio final por unidad, IVA incluido' })
  @IsInt()
  @Min(1)
  precioUnitario!: number;
}

export class TomarEncargoDto {
  @ApiProperty({ example: 'b2c3...' })
  @IsString()
  @MinLength(1)
  clienteId!: string;

  @ApiProperty({ example: '2026-08-08', description: 'El día que lo pasa a buscar' })
  @IsDateString()
  fechaRetiro!: string;

  @ApiProperty({ type: [ItemDeEncargoDto] })
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => ItemDeEncargoDto)
  items!: ItemDeEncargoDto[];

  @ApiPropertyOptional({ example: 10000, description: 'Lo que deja adelantado' })
  @IsOptional()
  @IsInt()
  @Min(0)
  senia?: number;

  @ApiPropertyOptional({ example: 'Sin nueces, feliz cumpleaños Sofía' })
  @IsOptional()
  @IsString()
  notas?: string;

  @ApiPropertyOptional({ description: 'A qué caja entra la seña' })
  @IsOptional()
  @IsString()
  cuentaId?: string;

  @ApiPropertyOptional({ enum: ['efectivo', 'transferencia', 'debito', 'credito'] })
  @IsOptional()
  @IsString()
  medioPago?: string;

  @ApiPropertyOptional({
    description:
      'Un precio bajo la lista más allá del tope del descuento: la autorización que dio un administrador con su ' +
      'clave, tal como la devuelve POST /mostrador/autorizar-descuento. Se gasta en este encargo. Sin ella, ' +
      '409 DESCUENTO_SIN_AUTORIZAR (salvo que la sesión sea de un administrador).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  autorizacionDescuentoId?: string;

  @ApiPropertyOptional({ description: 'Clave del intento: la misma clave dos veces es UN encargo' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  claveIdempotencia?: string;
  @ApiPropertyOptional({
    description:
      'Con la caja del local cerrada, confirma cobrar igual: el dinero queda fuera del cuadre. Sin esto, ' +
      'responde 409 CAJA_CERRADA_AL_VENDER, igual que Vender.',
  })
  @IsOptional()
  @IsBoolean()
  conCajaCerrada?: boolean;
}

export class RetirarEncargoDto {
  @ApiPropertyOptional({ enum: ['boleta', 'factura', 'ticket'], example: 'boleta' })
  @IsOptional()
  @IsString()
  @IsIn(['boleta', 'factura', 'ticket'])
  tipoDocumento?: string;

  @ApiPropertyOptional({
    description:
      'Entregar sin boleta (`ticket`) en un negocio que emite con el SII: la autorización que dio un ' +
      'administrador con su clave, tal como la devuelve POST /mostrador/autorizar-interno. Se gasta en ' +
      'este encargo. Sin ella, 409 INTERNO_SIN_AUTORIZAR (salvo que la sesión sea de un administrador).',
  })
  @IsOptional()
  @IsUUID()
  autorizacionInternoId?: string;

  @ApiPropertyOptional({ description: 'La caja que recibe el saldo' })
  @IsOptional()
  @IsString()
  cuentaId?: string;

  @ApiPropertyOptional({ enum: ['efectivo', 'transferencia', 'debito', 'credito'] })
  @IsOptional()
  @IsString()
  medioPago?: string;
  @ApiPropertyOptional({
    description:
      'Con la caja del local cerrada, confirma cobrar igual: el dinero queda fuera del cuadre. Sin esto, ' +
      'responde 409 CAJA_CERRADA_AL_VENDER, igual que Vender.',
  })
  @IsOptional()
  @IsBoolean()
  conCajaCerrada?: boolean;
}

export class AbonarEncargoDto {
  @ApiProperty({ example: 10000, description: 'Lo que deja ahora, además de lo que ya había dejado' })
  @IsInt()
  @Min(1)
  monto!: number;

  @ApiPropertyOptional({ enum: ['efectivo', 'transferencia', 'debito', 'credito'] })
  @IsOptional()
  @IsString()
  medioPago?: string;

  @ApiPropertyOptional({ description: 'A qué caja entra el abono' })
  @IsOptional()
  @IsString()
  cuentaId?: string;

  @ApiProperty({ description: 'Clave del intento: la misma clave dos veces es UN abono' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  claveIdempotencia!: string;
  @ApiPropertyOptional({
    description:
      'Con la caja del local cerrada, confirma cobrar igual: el dinero queda fuera del cuadre. Sin esto, ' +
      'responde 409 CAJA_CERRADA_AL_VENDER, igual que Vender.',
  })
  @IsOptional()
  @IsBoolean()
  conCajaCerrada?: boolean;
}

export class AnularEncargoDto {
  @ApiPropertyOptional({
    description:
      'Si le devolviste el abono: true sale de la caja solo; false el negocio se queda con él. Sin esto, no se mueve nada',
  })
  @IsOptional()
  @IsBoolean()
  devolverAbono?: boolean;

  @ApiPropertyOptional({ enum: ['efectivo', 'transferencia', 'debito', 'credito'], description: 'Con qué se devolvió lo que no se sabe con qué entró' })
  @IsOptional()
  @IsString()
  medioPago?: string;

  @ApiPropertyOptional({ description: 'De qué caja sale' })
  @IsOptional()
  @IsString()
  cuentaId?: string;

  @ApiPropertyOptional({ description: 'La clave de un administrador: devolver el abono saca plata de la caja' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  clave?: string;
}

/** Lo que se corrige de un encargo abierto (29-11-2026). Lo que no viene, no se toca. */
export class CorregirEncargoDto {
  @ApiPropertyOptional({ example: '2026-08-09', description: 'El nuevo día del retiro' })
  @IsOptional()
  @IsDateString()
  fechaRetiro?: string;

  @ApiPropertyOptional({ example: 'Que diga Feliz cumpleaños Sofía', nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  notas?: string | null;

  @ApiPropertyOptional({ type: [ItemDeEncargoDto], description: 'Lo encargado, entero: reemplaza lo que había' })
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ValidateNested({ each: true })
  @Type(() => ItemDeEncargoDto)
  items?: ItemDeEncargoDto[];

  @ApiPropertyOptional({
    description:
      'Un precio bajo la lista más allá del tope del descuento: la autorización que dio un administrador con su ' +
      'clave, tal como la devuelve POST /mostrador/autorizar-descuento. Se gasta en este encargo. Sin ella, ' +
      '409 DESCUENTO_SIN_AUTORIZAR (salvo que la sesión sea de un administrador).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  autorizacionDescuentoId?: string;
}
