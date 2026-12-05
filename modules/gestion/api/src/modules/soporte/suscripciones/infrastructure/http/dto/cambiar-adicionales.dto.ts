import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';
import { MAXIMO_DE_UN_ADICIONAL } from '@modules/tenancy/domain/value-objects/adicionales';

/** `PUT /suscripcion/adicionales`: las cantidades que quedan. El monto sale del backend. */
export class CambiarAdicionalesDto {
  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(0)
  @Max(MAXIMO_DE_UN_ADICIONAL)
  sucursales!: number;

  @ApiProperty({ example: 0 })
  @IsInt()
  @Min(0)
  @Max(MAXIMO_DE_UN_ADICIONAL)
  usuarios!: number;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(0)
  @Max(MAXIMO_DE_UN_ADICIONAL)
  packs!: number;
}
