import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, MinLength, MaxLength } from 'class-validator';

/** Entrar con el correo y la clave, sin escribir el negocio. */
export class IniciarSesionPorCorreoDto {
  @ApiProperty({ example: 'rosa@almacen.cl' })
  @IsEmail({}, { message: 'Revisa el correo, parece que le falta algo' })
  email!: string;

  @ApiProperty({ example: 'mi-password' })
  @IsString()
  @MinLength(6, { message: 'La clave necesita al menos 6 caracteres' })
  @MaxLength(128, { message: 'La clave puede tener hasta 128 caracteres' })
  password!: string;

  @ApiProperty({ example: 'elsol', required: false, description: 'El negocio elegido cuando el correo trabaja en varios' })
  @IsOptional()
  @IsString()
  subdominio?: string;
}
