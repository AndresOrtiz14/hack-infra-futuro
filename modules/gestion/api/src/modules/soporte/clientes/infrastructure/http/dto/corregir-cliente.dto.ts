import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsObject, IsOptional, IsString, MinLength, ValidateIf, ValidateNested } from 'class-validator';

/**
 * El contacto dentro de la corrección. Cada campo distingue tres cosas: no
 * viene (no se toca), viene con texto (se cambia) y viene `null` (se borra).
 */
export class CorregirContactoDto {
  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  direccion?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  telefono?: string | null;

  @ApiPropertyOptional({ nullable: true })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  email?: string | null;
}

/**
 * Corrección de la ficha de un cliente. Todo opcional: lo que no viene, no se
 * toca. Es la diferencia entre corregir el giro y borrarle al cliente la razón
 * social y la dirección de la factura.
 */
export class CorregirClienteDto {
  @ApiPropertyOptional({ example: 'Distribuidora del Sur' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  nombre?: string;

  @ApiPropertyOptional({ example: '76.123.456-7', nullable: true, description: 'null lo quita' })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  rut?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notas?: string;

  @ApiPropertyOptional({ type: CorregirContactoDto })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => CorregirContactoDto)
  contacto?: CorregirContactoDto;

  @ApiPropertyOptional({ nullable: true, description: 'Vacía vuelve al nombre de fantasía' })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  razonSocial?: string | null;

  @ApiPropertyOptional({ example: 'Venta al por menor', nullable: true })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  giro?: string | null;

  @ApiPropertyOptional({ description: 'Dirección FISCAL, la que sale en la factura', nullable: true })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  direccion?: string | null;

  @ApiPropertyOptional({ example: 'Concepción', nullable: true })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  comuna?: string | null;

  @ApiPropertyOptional({ example: 'Concepción', nullable: true })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  ciudad?: string | null;

  @ApiPropertyOptional({
    example: 'dte@distribuidoradelsur.cl',
    nullable: true,
    description: 'Casilla donde el cliente recibe sus facturas electrónicas. null o vacío la borra',
  })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  correoIntercambio?: string | null;
}
