import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString } from 'class-validator';

/** Datos de contacto del cliente (todos opcionales). */
export class ContactoClienteDto {
  @ApiPropertyOptional({ example: 'Av. Providencia 1234, Santiago' })
  @IsOptional()
  @IsString()
  direccion?: string | null;

  @ApiPropertyOptional({ example: '+56 9 1234 5678' })
  @IsOptional()
  @IsString()
  telefono?: string | null;

  @ApiPropertyOptional({ example: 'contacto@empresa.cl' })
  @IsOptional()
  @IsEmail()
  email?: string | null;
}
