import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

/** RN-01: el nombre nunca queda vacío. */
export class RenombrarProductoDto {
  @ApiProperty({ example: 'Cerveza Cristal 1L retornable' })
  @IsString()
  @MinLength(1)
  nuevoNombre!: string;
}
