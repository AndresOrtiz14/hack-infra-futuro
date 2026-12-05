import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';

/**
 * Códigos de rubro válidos: los cuatro de hoy y los tres que se juntaron el
 * 24-10-2026 (`generico`, `verduleria`, `bodega`), que el dominio traduce
 * (`RUBROS_QUE_SE_JUNTARON`). Se siguen aceptando para que un registro hecho
 * desde la vitrina de antes, o un enlace guardado, no responda 400.
 */
const RUBROS = [
  'almacen',
  'botilleria',
  'panaderia',
  'distribuidora',
  'generico',
  'verduleria',
  'bodega',
] as const;

export class CambiarRubroTenantDto {
  @ApiProperty({ enum: RUBROS, example: 'panaderia', description: 'Nuevo rubro (reaplica el preset de terminología/módulos)' })
  @IsIn(RUBROS)
  rubro!: string;
}
