import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsInt } from 'class-validator';

/**
 * Lo que elige el dueño para un tipo de documento. Acá se valida la forma; el
 * rango de la cantidad y las frecuencias permitidas las valida el dominio, que
 * contesta con su propio código (`CANTIDAD_DE_FOLIOS_FUERA_DE_RANGO`,
 * `FRECUENCIA_DE_PEDIDO_NO_PERMITIDA`) para que la pantalla sepa qué campo marcar.
 */
export class ConfigurarPedidoAutomaticoDto {
  @ApiProperty({ example: true, description: 'Si el sistema le pide folios al SII solo' })
  @IsBoolean()
  activo!: boolean;

  @ApiProperty({ example: 300, minimum: 1, maximum: 5000, description: 'Cuántos folios pedir cada vez' })
  @Type(() => Number)
  @IsInt()
  cantidad!: number;

  @ApiProperty({ enum: [1, 7, 15, 30], example: 7, description: 'Cada cuántos días revisar si hacen falta' })
  @Type(() => Number)
  @IsInt()
  cadaDias!: number;
}
