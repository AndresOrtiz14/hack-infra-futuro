import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, MinLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';

/** Datos de contacto opcionales del proveedor (teléfono, email, notas). */
export class ContactoProveedorDto {
  @ApiPropertyOptional({ example: '+56 9 1234 5678' })
  @IsOptional()
  @IsString()
  telefono?: string;

  @ApiPropertyOptional({ example: 'ventas@proveedor.cl', nullable: true })
  @IsOptional()
  @IsEmail()
  email?: string | null;

  @ApiPropertyOptional({ example: 'Entrega los martes' })
  @IsOptional()
  @IsString()
  notas?: string;
}

export class RegistrarProveedorDto {
  @ApiProperty({ example: 'Distribuidora Los Andes' })
  @IsString()
  @MinLength(1)
  nombre!: string;

  @ApiPropertyOptional({
    example: '76.123.456-7',
    nullable: true,
    description: 'RUT chileno; opcional (hay proveedores informales sin RUT)',
  })
  @IsOptional()
  @IsString()
  rut?: string | null;

  @ApiPropertyOptional({ type: ContactoProveedorDto, nullable: true })
  @IsOptional()
  @ValidateNested()
  @Type(() => ContactoProveedorDto)
  contacto?: ContactoProveedorDto | null;
}
