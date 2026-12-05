import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

/** Reabrir un cierre (C5-RF5): la clave de un admin, tipeada de nuevo, y el motivo. */
export class ReabrirCierreDto {
  @ApiProperty({ description: 'La clave de un administrador del negocio' })
  @IsString()
  @MinLength(1)
  @MaxLength(128, { message: 'La clave puede tener hasta 128 caracteres' })
  clave!: string;

  @ApiProperty({ example: 'Faltó contar el sobre de la mañana', description: 'Por qué se reabre. Obligatorio.' })
  @IsString()
  @MaxLength(200)
  motivo!: string;
}
