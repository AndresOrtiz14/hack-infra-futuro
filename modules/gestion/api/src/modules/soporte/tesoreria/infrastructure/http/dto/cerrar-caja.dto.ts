import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsIn, IsInt, IsObject, IsOptional, Min, ValidateNested } from 'class-validator';

/** Lo declarado para un medio que no es efectivo: el voucher, los comprobantes. */
export class DeclaradoPorMedioDto {
  @ApiProperty({ enum: ['tarjeta', 'transferencia', 'cheque'], example: 'tarjeta' })
  @IsIn(['tarjeta', 'transferencia', 'cheque'])
  medio!: 'tarjeta' | 'transferencia' | 'cheque';

  @ApiProperty({ example: 115000, description: 'Total declarado para ese medio, CLP (entero, >= 0)' })
  @IsInt()
  @Min(0)
  monto!: number;

  @ApiPropertyOptional({
    example: 6,
    description: 'C3: el "NUMERO DE VENTAS" del voucher (solo tarjeta). Opcional.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  operaciones?: number;
}

/**
 * El cierre aporta lo que el cajero DECLARA: cuánto contó de efectivo y, desde
 * C2, el total del voucher de tarjeta y de las transferencias verificadas.
 * Todo lo esperado (saldo inicial, cobros por medio, egresos, ventas del día)
 * lo calcula el servidor desde el kardex y los cobros — antes venían los cinco
 * totales en el body y se les creía.
 */
export class CerrarCajaDto {
  @ApiProperty({ example: 187230, description: 'Efectivo contado en el cajón, CLP (entero, >= 0)' })
  @IsInt()
  @Min(0)
  contado!: number;

  @ApiPropertyOptional({
    example: { '10000': 3, '1000': 5, '500': 8 },
    description: 'Conteo por corte { denominación: cantidad }. Si viene, tiene que sumar exacto lo contado.',
  })
  @IsOptional()
  @IsObject()
  billetaje?: Record<string, number>;

  @ApiPropertyOptional({
    type: [DeclaradoPorMedioDto],
    example: [
      { medio: 'tarjeta', monto: 115000 },
      { medio: 'transferencia', monto: 30000 },
    ],
    description:
      'C2: lo declarado para tarjeta (total del voucher de cierre de Transbank), transferencia y cheque. ' +
      'Si no viene, se cierra solo el efectivo y esos medios quedan sin declaración (no en cero).',
  })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => DeclaradoPorMedioDto)
  declarados?: DeclaradoPorMedioDto[];

  @ApiPropertyOptional({
    example: 20000,
    description:
      'Cuánto queda en el cajón para mañana. Lo demás de lo contado se anota como "Retiro al cerrar la caja". ' +
      'Sin esto no se retira nada. No puede ser más que lo contado.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  dejaEnCajon?: number;

  @ApiPropertyOptional({
    example: true,
    description:
      'Cerrar igual aunque haya ventas del turno sin cobro (409 HAY_VENTAS_SIN_COBRO). Solo vale para un ' +
      'administrador, y queda en la bitácora. Sin esto, el cierre con ventas del turno sin cobro se frena.',
  })
  @IsOptional()
  @IsBoolean()
  cerrarConVentasSinCobro?: boolean;
}
