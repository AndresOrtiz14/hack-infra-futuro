import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsOptional, IsString, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { ContactoClienteDto } from './contacto-cliente.dto';

export class RegistrarClienteDto {
  @ApiProperty({ example: 'Comercial Los Andes SpA' })
  @IsString()
  @MinLength(1)
  nombre!: string;

  @ApiPropertyOptional({ example: '76.543.210-K', description: 'RUT del cliente (opcional)' })
  @IsOptional()
  @IsString()
  rut?: string | null;

  @ApiPropertyOptional({ type: ContactoClienteDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ContactoClienteDto)
  contacto?: ContactoClienteDto | null;

  @ApiPropertyOptional({ example: 'Paga a 30 días' })
  @IsOptional()
  @IsString()
  notas?: string;

  // LOS DATOS DE FACTURA EN EL MISMO PASO DEL ALTA.
  //
  // El caso de uso ya los recibía, pero el cuerpo los descartaba (el
  // ValidationPipe saca lo que el DTO no declara): el cliente nacía sin giro ni
  // dirección y la primera factura rebotaba. Había que volver a abrir la ficha
  // para completarlos.

  @ApiPropertyOptional({ example: 'Comercial Los Andes SpA', description: 'Razón social. Sin ella, el nombre' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  razonSocial?: string;

  @ApiPropertyOptional({ example: 'Venta de artículos de oficina' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  giro?: string | null;

  @ApiPropertyOptional({ example: 'Av. Providencia 1234', description: 'La dirección de la factura' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  direccion?: string | null;

  @ApiPropertyOptional({ example: 'Providencia' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  comuna?: string | null;

  @ApiPropertyOptional({ example: 'Santiago' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  ciudad?: string | null;
}
