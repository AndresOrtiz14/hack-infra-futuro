import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsDate, IsOptional, IsString, MinLength } from 'class-validator';

/**
 * Registra los metadatos de un certificado digital (firma electrónica) usado
 * para timbrar DTEs ante el SII. El archivo del certificado en sí no pasa
 * por acá (RN fuera de alcance de este endpoint); solo su huella para
 * trazabilidad y control de vigencia.
 */
export class RegistrarCertificadoDto {
  @ApiProperty({ example: '76123456-0', description: 'RUT del contribuyente titular del certificado (con guion, sin puntos)' })
  @IsString()
  @MinLength(3)
  rutContribuyente!: string;

  @ApiProperty({ example: '123456789', description: 'Número de serie del certificado digital' })
  @IsString()
  @MinLength(1)
  serie!: string;

  @ApiProperty({ example: '2027-07-19T00:00:00.000Z', description: 'Fecha de vencimiento del certificado (ISO 8601)' })
  @Type(() => Date)
  @IsDate()
  notValidAfter!: Date;

  @ApiPropertyOptional({ description: 'Cargarlo aunque venza antes que el certificado vigente (igual que al subir el archivo)' })
  @IsOptional()
  @IsBoolean()
  reemplazarAunqueVenzaAntes?: boolean;
}
