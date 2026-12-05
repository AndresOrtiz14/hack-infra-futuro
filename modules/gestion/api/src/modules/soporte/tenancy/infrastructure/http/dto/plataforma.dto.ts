import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { PLANES_QUE_SE_RECIBEN } from '../../../application/plan/precios-por-plan';
import { MAXIMO_DE_UN_ADICIONAL } from '../../../domain/value-objects/adicionales';
import { MENSAJE_PLAN_NO_SE_OFRECE } from '../../../tenancy.exceptions';
/** Con qué pagó el negocio cuando el pago se anota a mano. */
const MEDIOS = ['transferencia', 'efectivo', 'otro'] as const;

/** `POST /plataforma/negocios/:id/pagos` (O4-RF4). */
export class RegistrarPagoAManoDto {
  // Solo se cobra un plan que se vende: un negocio en Pro paga Inicio o Pyme.
  @ApiProperty({ enum: PLANES_QUE_SE_RECIBEN, example: 'inicio' })
  @IsIn(PLANES_QUE_SE_RECIBEN, { message: MENSAJE_PLAN_NO_SE_OFRECE })
  plan!: string;

  @ApiProperty({ example: 2, description: 'Meses que cubre el pago, de 1 a 36' })
  @IsInt()
  @Min(1)
  @Max(36)
  meses!: number;

  @ApiProperty({ example: 119980, description: 'Lo que pagó, en pesos con IVA. Puede ser 0 (cortesía).' })
  @IsInt()
  @Min(0)
  monto!: number;

  @ApiProperty({ enum: MEDIOS, example: 'transferencia' })
  @IsIn(MEDIOS, { message: 'El medio es transferencia, efectivo u otro' })
  medio!: string;

  @ApiPropertyOptional({ example: 'Transferencia del 14-09, comprobante 88123' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  nota?: string;

  @ApiPropertyOptional({
    example: '9f1c2b7e-4a0d-4f7e-9a51-2b7c0d1e3f44',
    description:
      'Un identificador por intento, para que el doble clic no anote dos veces el mismo pago. Si no viene, cada llamada es un pago nuevo.',
  })
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(100)
  referencia?: string;
}

/** `PATCH /plataforma/negocios/:id/prueba` (O4-RF5). */
export class ExtenderPruebaDto {
  @ApiProperty({ example: 7, description: 'Días más de prueba, de 1 a 365' })
  @IsInt()
  @Min(1)
  @Max(365)
  dias!: number;
}

/** `PATCH /plataforma/negocios/:id/plan` (O4-RF7). */
export class CambiarPlanDelNegocioDto {
  @ApiProperty({ enum: PLANES_QUE_SE_RECIBEN, example: 'inicio' })
  @IsIn(PLANES_QUE_SE_RECIBEN, { message: MENSAJE_PLAN_NO_SE_OFRECE })
  plan!: string;
}

/** `PATCH /plataforma/negocios/:id/adicionales`: lo que el negocio suma al plan. */
export class DefinirAdicionalesDto {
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
