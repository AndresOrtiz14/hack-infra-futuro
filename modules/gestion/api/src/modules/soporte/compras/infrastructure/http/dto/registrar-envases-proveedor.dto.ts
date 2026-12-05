import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FechaSinHora } from '@shared/infrastructure/nest/fecha-sin-hora.transform';
import { IsDate, IsInt, IsOptional, IsString, Min, MinLength } from 'class-validator';

export class RegistrarEnvasesProveedorDto {
  @ApiProperty({ example: 'a3f1...', description: 'Id del proveedor' })
  @IsString()
  @MinLength(1)
  proveedorId!: string;

  @ApiPropertyOptional({ example: '2026-08-07T00:00:00.000Z', description: 'Del viaje. Por defecto hoy' })
  @IsOptional()
  @IsDate()
  @FechaSinHora()
  fecha?: Date;

  @ApiPropertyOptional({ example: 12, description: 'Cajones que te dejó y le debes' })
  @IsOptional()
  @IsInt()
  @Min(0)
  recibidos?: number;

  @ApiPropertyOptional({ example: 8, description: 'Cajones vacíos que le devolviste en ese viaje' })
  @IsOptional()
  @IsInt()
  @Min(0)
  devueltos?: number;

  @ApiPropertyOptional({ example: 'Quedaron 4 en el depósito' })
  @IsOptional()
  @IsString()
  nota?: string;
}
