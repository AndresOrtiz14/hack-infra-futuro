import { ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsNumber, IsOptional, IsString, IsUUID, Max, Min, MinLength, ValidateIf } from 'class-validator';

/**
 * Corrección de un usuario ya creado. Lo que no viene, no se toca.
 *
 * No incluye contraseña ni permisos: el reseteo de clave va por
 * `PATCH /usuarios/:id/password` y los módulos por otorgar/revocar, cada uno
 * con su propia regla.
 */
export class CorregirUsuarioDto {
  @ApiPropertyOptional({ example: 'María Pérez' })
  @IsOptional()
  @IsString()
  nombre?: string;

  @ApiPropertyOptional({ example: 'maria', description: 'Con lo que entra al sistema. Único por empresa.' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  username?: string;

  @ApiPropertyOptional({ example: 'maria@negocio.cl', nullable: true, description: 'null o vacío lo saca' })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  email?: string | null;

  @ApiPropertyOptional({
    example: 3,
    nullable: true,
    description:
      'Porcentaje de comisión sobre lo COBRADO (no sobre lo vendido). null la saca',
  })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsNumber()
  @Min(0)
  @Max(100)
  comisionPorcentaje?: number | null;

  @ApiPropertyOptional({
    nullable: true,
    description:
      'En qué local trabaja. null lo libera de todos (el admin), y ahí puede cambiar de sucursal ' +
      'y ver el consolidado.',
  })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsUUID()
  sucursalId?: string | null;

  @ApiPropertyOptional({
    type: [String],
    description: 'Los otros locales donde también trabaja, además de sucursalId (24-10-2026). Elige en cuál al entrar.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsUUID('all', { each: true })
  otrosLocales?: string[];
}
