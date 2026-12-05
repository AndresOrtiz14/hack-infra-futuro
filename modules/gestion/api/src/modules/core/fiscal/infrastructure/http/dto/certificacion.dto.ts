import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class MarcarPasoDto {
  @ApiPropertyOptional({
    example: '2026-09-18',
    description: 'Solo en la postulación: el día en que el negocio entró al ambiente de pruebas. Por defecto, hoy.',
  })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'La fecha va como 2026-09-18' })
  dia?: string;
}

export class SistemaGratuitoDto {
  @ApiProperty({ description: 'Si hoy emite boletas en el sistema gratuito del SII (código 890)' })
  @IsBoolean()
  usa!: boolean;
}

export class FoliosDePruebaDto {
  @ApiProperty({ description: 'El archivo de folios (CAF) de boleta del ambiente de pruebas, tal cual lo entrega el SII' })
  @IsString()
  @MinLength(50, { message: 'Ese archivo está vacío o cortado' })
  // Un CAF pesa unos 3 KB; esto solo frena que suban otra cosa.
  @MaxLength(60_000, { message: 'Ese archivo es demasiado grande para ser un archivo de folios' })
  cafXml!: string;
}
