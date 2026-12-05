import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { PLANES_QUE_SE_RECIBEN } from '../../../application/plan/precios-por-plan';
import { MENSAJE_PLAN_NO_SE_OFRECE } from '../../../tenancy.exceptions';

export class ActivarPlanTenantDto {
  // Solo los planes que se venden: Pro ya no se activa.
  @ApiProperty({ enum: PLANES_QUE_SE_RECIBEN, example: 'inicio', description: 'Plan a activar (saca al tenant del trial)' })
  @IsIn(PLANES_QUE_SE_RECIBEN, { message: MENSAJE_PLAN_NO_SE_OFRECE })
  plan!: string;
}
