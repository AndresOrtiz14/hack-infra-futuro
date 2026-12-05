import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class CambiarSubdominioTenantDto {
  /**
   * Solo el nombre, sin el dominio. El formato y las palabras reservadas los
   * valida el VO `Subdominio`, que además lo pasa a minúsculas: escribir
   * "DonClaudioMinimarket" termina en `donclaudiominimarket`.
   */
  @ApiProperty({
    example: 'donclaudiominimarket',
    description: 'La dirección nueva, sin el dominio (3 a 40 caracteres)',
  })
  @IsString()
  @MinLength(3)
  subdominio!: string;
}
