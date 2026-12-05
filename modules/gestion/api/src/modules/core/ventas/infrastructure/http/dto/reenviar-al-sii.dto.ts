import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsNotEmpty, IsOptional, IsString, MaxLength, ValidateNested } from 'class-validator';

/** Los datos del cliente corregidos. Solo eso se corrige al volver a mandar (decisión del 18-10). */
export class ReceptorCorregidoDto {
  @ApiProperty({ example: '12.345.678-5', description: 'RUT con guion y dígito verificador' })
  @IsString()
  @IsNotEmpty({ message: 'Escribe el RUT del cliente' })
  @MaxLength(15)
  rut!: string;

  @ApiPropertyOptional({ example: 'Juana Pérez' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  razonSocial?: string | null;

  @ApiPropertyOptional({ example: 'Almacén' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  giro?: string | null;

  @ApiPropertyOptional({ example: 'Calle 1 123' })
  @IsOptional()
  @IsString()
  @MaxLength(70)
  direccion?: string | null;

  @ApiPropertyOptional({ example: 'Concepción' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  comuna?: string | null;

  @ApiPropertyOptional({ example: 'Concepción' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  ciudad?: string | null;
}

/** Volver a mandar al SII una venta que rechazó. Sin `receptor`, se manda igual que antes. */
export class ReenviarAlSiiDto {
  @ApiPropertyOptional({ type: ReceptorCorregidoDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => ReceptorCorregidoDto)
  receptor?: ReceptorCorregidoDto | null;

  @ApiPropertyOptional({ description: 'La clave de un administrador, cuando quien lo manda no lo es' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  clave?: string | null;
}

/** "Volver a enviar todas": solo la clave, cuando quien lo pide no es administrador. */
export class ReenviarRechazadasDto {
  @ApiPropertyOptional({ description: 'La clave de un administrador, cuando quien lo manda no lo es' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  clave?: string | null;
}
