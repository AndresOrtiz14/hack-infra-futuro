import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength, MaxLength } from 'class-validator';

/** El cuerpo de las acciones que piden la clave de nuevo. */
export class ConfirmarConClaveDto {
  @ApiProperty({ description: 'La clave del usuario de la sesión, tipeada de nuevo' })
  @IsString()
  @MinLength(1)
  @MaxLength(128, { message: 'La clave puede tener hasta 128 caracteres' })
  clave!: string;
}
