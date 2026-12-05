import { Injectable } from '@nestjs/common';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { EnElNegocioPort } from '../../application/ports/en-el-negocio.port';

/** Cumple `EnElNegocioPort` abriendo el ámbito del negocio, como los crons. */
@Injectable()
export class EnElNegocioAdapter implements EnElNegocioPort {
  correr<T>(negocioId: string, trabajo: () => Promise<T>): Promise<T> {
    return TenantContext.run(negocioId, trabajo);
  }
}
