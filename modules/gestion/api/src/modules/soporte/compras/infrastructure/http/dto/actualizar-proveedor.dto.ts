import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MinLength, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { ContactoProveedorDto } from './registrar-proveedor.dto';

export class ActualizarProveedorDto {
  @ApiProperty({ example: 'Distribuidora Los Andes' })
  @IsString()
  @MinLength(1)
  nombre!: string;

  @ApiPropertyOptional({
    example: '76.123.456-7',
    nullable: true,
    description: 'RUT chileno; omitido o null lo quita',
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
