import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsNotIn, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

/**
 * Lo más que puede mover un redondeo, para cualquier lado.
 *
 * Sale de la regla, no de una preferencia: se redondea al múltiplo de $10 más
 * cercano, así que la diferencia está entre -$5 y +$4. Se toma $5 parejo para
 * los dos lados y queda con margen.
 */
export const TOPE_DEL_REDONDEO = 5;

/**
 * LA DIFERENCIA DE MONEDAS DE UNA VENTA EN EFECTIVO, Y NADA MÁS.
 *
 * En Chile no circulan monedas de $1 ni de $5, así que el efectivo de una venta
 * de $1.234 se cobra redondeado (Ley 20.956) y la diferencia entra a la caja
 * como movimiento propio, para que el cajón cuadre al arquear en vez de
 * aparecer un descuadre de monedas que nadie sabe explicar.
 *
 * Es su propio DTO y no el de un movimiento cualquiera PORQUE EL QUE LO MANDA
 * ES EL CAJERO. El mostrador necesita anotar esas monedas, pero abrirle
 * `POST /cuentas/:id/movimientos` a quien solo tiene Ventas sería darle una
 * cuenta donde escribir el número que quiera: con este tope, lo peor que puede
 * anotar son cinco pesos.
 */
export class RedondeoDeEfectivoDto {
  @ApiProperty({
    example: -4,
    description:
      'Lo que el redondeo le suma (positivo) o le saca (negativo) al cajón, en CLP. Entre -5 y 5, y distinto de 0',
  })
  @IsInt()
  @Min(-TOPE_DEL_REDONDEO)
  @Max(TOPE_DEL_REDONDEO)
  // Un redondeo de $0 no es un movimiento: no hay monedas que explicar, y
  // anotarlo dejaría el kardex lleno de líneas de cero.
  @IsNotIn([0])
  delta!: number;

  @ApiProperty({ example: 'Redondeo en efectivo (Boleta 1234)', maxLength: 200 })
  @IsString()
  @MinLength(1)
  // La columna es varchar(200): sin este tope revienta en la base (22001) y
  // sale como 500 en vez de un 400 que se entiende.
  @MaxLength(200)
  concepto!: string;

  /**
   * OBLIGATORIA, a diferencia del movimiento libre. El mostrador la manda
   * siempre (`redondeo:<id de la venta>`), y sin ella nada impedía anotar el
   * mismo redondeo muchas veces seguidas y llenar el kardex de líneas de $5.
   */
  @ApiProperty({
    example: 'redondeo:a3f1...',
    description: 'Identifica el redondeo: dos llamadas con la misma referencia son una sola',
    maxLength: 120,
  })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  referenciaId!: string;
}
