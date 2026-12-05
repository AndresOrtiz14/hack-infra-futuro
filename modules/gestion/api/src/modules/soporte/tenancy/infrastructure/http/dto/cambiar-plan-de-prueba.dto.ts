import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { PLANES_QUE_SE_RECIBEN } from '../../../application/plan/precios-por-plan';
import { MENSAJE_PLAN_NO_SE_OFRECE } from '../../../tenancy.exceptions';

export class CambiarPlanDePruebaDto {
  // Solo los planes que se venden: Pro ya no se prueba (tampoco se paga).
  @ApiProperty({ enum: PLANES_QUE_SE_RECIBEN, example: 'inicio', description: 'El plan que se quiere probar' })
  @IsIn(PLANES_QUE_SE_RECIBEN, { message: MENSAJE_PLAN_NO_SE_OFRECE })
  plan!: string;
}
