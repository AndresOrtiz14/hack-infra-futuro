import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsIn, IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { MEDIOS_DEL_ABONO } from '../../../application/ports/abonos-de-tarjeta.port';
import type { MedioDelAbono } from '../../../application/ports/abonos-de-tarjeta.port';

/**
 * El abono de Transbank (C4-RF1): lo que dice el banco, cuándo, y qué cubre.
 * La comisión NO se manda: es la diferencia entre lo conciliado y lo abonado
 * y la calcula el servidor.
 */
export class RegistrarAbonoTarjetaDto {
  @ApiProperty({ example: 98100, description: 'Lo que el banco abonó, CLP entero (neto de comisión, como llega)' })
  @IsInt()
  @Min(1)
  montoAbonado!: number;

  @ApiProperty({ example: '2026-08-18', description: 'El día del abono (YYYY-MM-DD)' })
  @IsDateString()
  fecha!: string;

  @ApiPropertyOptional({ example: '2026-08-14', description: 'Desde qué día cubre el abono (opcional)' })
  @IsOptional()
  @IsDateString()
  desde?: string;

  @ApiPropertyOptional({ example: '2026-08-15', description: 'Hasta qué día cubre el abono (opcional)' })
  @IsOptional()
  @IsDateString()
  hasta?: string;

  @ApiPropertyOptional({
    example: 100000,
    description: 'Lo vendido que este abono cubre, si prefieres declararlo en vez de calcularlo por período',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  montoConciliado?: number;

  @ApiPropertyOptional({
    enum: MEDIOS_DEL_ABONO,
    description: 'De qué es el depósito: solo débito, solo crédito o los dos juntos (por defecto, los dos)',
  })
  @IsOptional()
  @IsIn(MEDIOS_DEL_ABONO, { message: 'El depósito es de débito, de crédito o de los dos (ambos).' })
  medio?: MedioDelAbono;

  @ApiProperty({ description: 'La cuenta del banco a la que llegó la plata' })
  @IsString()
  destinoId!: string;

  @ApiPropertyOptional({ description: 'La cuenta de "Transbank por cobrar". Si no viene, la configurada para débito.' })
  @IsOptional()
  @IsString()
  origenId?: string;

  @ApiPropertyOptional({ description: 'Dos llamadas con la misma clave son UN solo abono' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  clave?: string;
}
