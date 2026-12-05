import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

/**
 * Lo que un negocio le enseña al diccionario COMPARTIDO entre todos los
 * negocios. Con largo máximo (#11 de la lista del 29-11-2026): sin él, un
 * negocio podía escribir un nombre de un millón de letras que después veían los
 * demás al escanear. Los topes son los de la ficha del producto (nombre de 255,
 * marca de 80), así que nada que se guarde como producto queda fuera.
 */
export class RegistrarCodigoBarrasDto {
  @ApiProperty({ example: '7801610001196', description: 'Código EAN-8 o EAN-13 (con checksum válido)' })
  @IsString()
  @MaxLength(14)
  ean!: string;

  @ApiProperty({ example: 'Coca Cola 1.5L' })
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  nombre!: string;

  @ApiPropertyOptional({ example: 'Coca-Cola' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  marca?: string;
}
