import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsOptional, IsString, IsUUID, MinLength, MaxLength, ValidateIf } from 'class-validator';

export class RegistrarUsuarioDto {
  @ApiProperty({ example: 'tomas', description: 'Nombre de usuario (3 a 30 caracteres)' })
  @IsString()
  @MinLength(1)
  username!: string;

  @ApiProperty({ example: 'mi-password-seguro', description: 'Clave en texto plano (mínimo 8 caracteres)' })
  @IsString()
  @MinLength(8)
  @MaxLength(128, { message: 'La clave puede tener hasta 128 caracteres' })
  password!: string;

  @ApiPropertyOptional({ example: 'Tomás Paris' })
  @IsOptional()
  @IsString()
  nombre?: string;

  @ApiPropertyOptional({
    example: 'tomas@empresa.cl',
    nullable: true,
    description: 'Correo del usuario (opcional; usa null para dejarlo vacío)',
  })
  @IsOptional()
  @IsEmail()
  email?: string | null;

  @ApiPropertyOptional({
    example: false,
    description: 'Si el usuario es administrador del tenant (accede a todos los módulos)',
  })
  @IsOptional()
  @IsBoolean()
  esAdmin?: boolean;

  @ApiPropertyOptional({
    example: ['ventas', 'dashboard'],
    description: 'Claves de los módulos que se le otorgan al usuario',
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  modulos?: string[];

  @ApiPropertyOptional({
    nullable: true,
    description:
      'En qué local trabaja. null o ausente = todos los locales, que con más de un local abierto ' +
      'es solo para administradores.',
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
