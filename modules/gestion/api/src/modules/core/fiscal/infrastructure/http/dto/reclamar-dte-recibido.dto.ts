import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

/** Por qué se reclama una factura que llegó (F5.6). Va en la respuesta al emisor. */
export class ReclamarDteRecibidoDto {
  @ApiProperty({ example: 'La mercadería no llegó', description: 'El motivo del reclamo, que lee el emisor' })
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  motivo!: string;
}
