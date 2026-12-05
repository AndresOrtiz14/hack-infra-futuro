import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { PERIODICIDADES, PLANES_QUE_SE_RECIBEN } from '../../../domain/value-objects/plan-contratado';
import { MENSAJE_PLAN_NO_SE_OFRECE } from '../../../suscripciones.exceptions';

/**
 * El plan y cada cuánto se paga: el monto lo decide el backend (O3-RN3). Y solo uno de los que se
 * venden: pedir Pro responde 400 con el mismo mensaje que el resto de los
 * pedidos que eligen un plan.
 */
export class PagarConTarjetaDto {
  @ApiProperty({ enum: PLANES_QUE_SE_RECIBEN, example: 'inicio', description: 'El plan que se quiere pagar' })
  @IsIn(PLANES_QUE_SE_RECIBEN, { message: MENSAJE_PLAN_NO_SE_OFRECE })
  plan!: string;

  /**
   * Por mes o por año. Sin él es mensual: así pagaba todo el mundo antes del
   * 11-10-2026, y un front viejo sigue funcionando igual.
   */
  @ApiPropertyOptional({ enum: PERIODICIDADES, example: 'anual', description: 'Cada cuánto se cobra' })
  @IsOptional()
  @IsIn(PERIODICIDADES, { message: 'Se paga mensual o anual' })
  periodicidad?: string;
}
