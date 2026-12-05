import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsOptional, IsString, ValidateNested } from 'class-validator';

/** Una fila del archivo, tal cual vino del Excel. */
export class FilaClienteDto {
  @ApiProperty({ example: 'Comercial Los Andes SpA' })
  @IsString()
  nombre!: string;

  @ApiPropertyOptional({ example: '76.123.456-0' })
  @IsOptional()
  @IsString()
  rut?: string;

  @ApiPropertyOptional({ example: 'contacto@losandes.cl' })
  @IsOptional()
  @IsString()
  email?: string;

  @ApiPropertyOptional({ example: '+56 9 1234 5678' })
  @IsOptional()
  @IsString()
  telefono?: string;

  @ApiPropertyOptional({ example: 'Av. Las Condes 1234' })
  @IsOptional()
  @IsString()
  direccion?: string;

  @ApiPropertyOptional({ example: 'Comercial Los Andes SpA' })
  @IsOptional()
  @IsString()
  razonSocial?: string;

  @ApiPropertyOptional({ example: 'Venta al por mayor' })
  @IsOptional()
  @IsString()
  giro?: string;

  @ApiPropertyOptional({ example: 'Las Condes' })
  @IsOptional()
  @IsString()
  comuna?: string;

  @ApiPropertyOptional({ example: 'Santiago' })
  @IsOptional()
  @IsString()
  ciudad?: string;
}

export class ImportarClientesDto {
  @ApiProperty({ type: [FilaClienteDto] })
  @IsArray()
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => FilaClienteDto)
  filas!: FilaClienteDto[];
}
