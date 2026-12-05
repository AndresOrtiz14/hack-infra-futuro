import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MinLength, MaxLength } from 'class-validator';

/**
 * Clave EN TEXTO PLANO, igual que `RegistrarUsuarioDto`: el hasheo ocurre
 * del lado del servidor (`BcryptHashService`, en el controller).
 *
 * Antes este endpoint pedía el `passwordHash` ya calculado mientras el registro
 * tomaba texto plano. Esa asimetría no era una decisión de seguridad: obligaba
 * al cliente a conocer el algoritmo y el costo del bcrypt, y en la práctica
 * dejaba el cambio de clave sin poder llamarse desde ninguna pantalla —
 * o sea que nadie podía cambiar la clave inicial del admin.
 */
export class CambiarPasswordDto {
  @ApiProperty({
    example: 'mi-password-nueva',
    description: 'Clave nueva en texto plano (mínimo 8 caracteres)',
  })
  @IsString()
  @MinLength(8)
  @MaxLength(128, { message: 'La clave puede tener hasta 128 caracteres' })
  password!: string;

  /**
   * La clave que usa hoy. Solo hace falta si el administrador se cambia la
   * SUYA por esta ruta (29-11-2026); para otro usuario no se pide.
   */
  @ApiPropertyOptional({ description: 'La clave actual, si se cambia la propia' })
  @IsOptional()
  @IsString()
  @MaxLength(128, { message: 'La clave puede tener hasta 128 caracteres' })
  passwordActual?: string;
}
