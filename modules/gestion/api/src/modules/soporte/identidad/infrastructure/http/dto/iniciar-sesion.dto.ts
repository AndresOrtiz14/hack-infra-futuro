import { IsString, MinLength, MaxLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class IniciarSesionDto {
  @ApiProperty({ example: 'admin' })
  @IsString()
  username!: string;

  @ApiProperty({ example: 'mi-password' })
  @IsString()
  @MinLength(6)
  @MaxLength(128, { message: 'La clave puede tener hasta 128 caracteres' })
  password!: string;
}
