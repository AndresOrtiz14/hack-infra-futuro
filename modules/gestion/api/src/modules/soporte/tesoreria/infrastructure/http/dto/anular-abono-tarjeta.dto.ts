import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

/** Anular un depósito de la máquina de tarjetas: la clave de un admin, tipeada de nuevo, y el motivo. */
export class AnularAbonoTarjetaDto {
  @ApiProperty({ description: 'La clave de un administrador del negocio' })
  @IsString()
  @MinLength(1)
  @MaxLength(128, { message: 'La clave puede tener hasta 128 caracteres' })
  clave!: string;

  @ApiProperty({ example: 'Se anotó con el monto equivocado', description: 'Por qué se anula. Obligatorio.' })
  @IsString()
  @MinLength(3, { message: 'Escribe el motivo: por qué se anula este depósito' })
  @MaxLength(150)
  motivo!: string;
}
