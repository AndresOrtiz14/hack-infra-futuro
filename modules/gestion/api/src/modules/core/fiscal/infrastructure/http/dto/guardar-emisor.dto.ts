import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsInt, IsString, Max, Min, MinLength } from 'class-validator';

/** Datos fiscales del contribuyente que emite. Se reemplazan completos. */
export class GuardarEmisorDto {
  @ApiProperty({ example: '76123456-7', description: 'RUT del emisor (se valida el dígito verificador)' })
  @IsString()
  @MinLength(3)
  rut!: string;

  @ApiProperty({ example: 'Comercial Los Robles SpA' })
  @IsString()
  @MinLength(1)
  razonSocial!: string;

  @ApiProperty({ example: 'Venta al por menor de bebidas' })
  @IsString()
  @MinLength(1)
  giro!: string;

  @ApiProperty({ example: [471100], description: 'Códigos ACTECO del SII: de 1 a 4, de hasta 6 cifras', type: [Number] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(4, {
    message: 'El SII acepta hasta 4 códigos de actividad económica en cada documento: elige los 4 principales de tu negocio.',
  })
  @IsInt({ each: true })
  @Max(999_999, {
    each: true,
    message: 'Cada código de actividad económica tiene de 1 a 6 cifras, como aparece en el SII (por ejemplo 471100).',
  })
  actividadEconomica!: number[];

  @ApiProperty({ example: 'Av Providencia 1234' })
  @IsString()
  @MinLength(1)
  direccionOrigen!: string;

  @ApiProperty({ example: 'Providencia' })
  @IsString()
  @MinLength(1)
  comunaOrigen!: string;

  @ApiProperty({ example: '2026-01-15', description: "AAAA-MM-DD, o '0' en certificación" })
  @IsString()
  @MinLength(1)
  fechaResolucion!: string;

  @ApiProperty({ example: 80, description: 'Número de la resolución que autoriza a emitir DTE' })
  @IsInt()
  @Min(0)
  numeroResolucion!: number;
}
