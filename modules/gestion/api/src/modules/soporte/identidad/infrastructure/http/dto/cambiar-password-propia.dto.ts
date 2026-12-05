import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength, MaxLength } from 'class-validator';

/**
 * Cambio de la clave PROPIA. Pide la actual, a diferencia del reseteo que
 * hace el dueño sobre otro usuario: acá el que la cambia es el propio dueño de
 * la cuenta, y sin ese paso una sesión dejada abierta en el mostrador alcanza
 * para que un tercero se quede con el usuario.
 *
 * Ambas en texto plano: el bcrypt vive en el servidor.
 */
export class CambiarPasswordPropiaDto {
  @ApiProperty({ description: 'La clave con la que entra hoy' })
  @IsString()
  @MinLength(1)
  @MaxLength(128, { message: 'La clave puede tener hasta 128 caracteres' })
  passwordActual!: string;

  @ApiProperty({ description: 'La nueva, mínimo 8 caracteres' })
  @IsString()
  @MinLength(8)
  @MaxLength(128, { message: 'La clave puede tener hasta 128 caracteres' })
  passwordNueva!: string;
}
