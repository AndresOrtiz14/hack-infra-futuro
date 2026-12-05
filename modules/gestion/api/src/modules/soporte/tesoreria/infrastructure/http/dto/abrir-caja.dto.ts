import { ApiPropertyOptional, ApiProperty } from '@nestjs/swagger';
import { IsDate, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class AbrirCajaDto {
  @ApiProperty({
    example: 'cu1e2n3t4-0000-0000-0000-000000000000',
    description: 'Id de la cuenta cuya caja se abre',
  })
  @IsString()
  cuentaId!: string;

  /**
   * Lo que se contó en el cajón al abrir. Con esto el servidor deja la caja en
   * lo contado en la MISMA transacción que abre (ver `AperturaDeCajaPort`).
   * Sin esto se abre con lo anotado, como antes.
   */
  @ApiPropertyOptional({ example: 40860, description: 'Lo contado en el cajón al abrir, CLP' })
  @IsOptional()
  @IsInt()
  @Min(0)
  contado?: number;

  /**
   * ACEPTADA PERO IGNORADA (compatibilidad con el front desplegado, que la
   * sigue mandando). La hora de apertura la estampa el SERVIDOR dentro de la
   * misma transacción que congela el saldo: la fecha del navegador venía del
   * reloj del dispositivo, y una tablet atrasada veinte minutos abría el turno
   * en el pasado — el arqueo volvía a sumar todo lo de ese desfase, que ya
   * estaba dentro de la foto del saldo inicial.
   */
  @ApiPropertyOptional({ description: 'Ignorada: la hora de apertura la pone el servidor', deprecated: true })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  fecha?: Date;
}
