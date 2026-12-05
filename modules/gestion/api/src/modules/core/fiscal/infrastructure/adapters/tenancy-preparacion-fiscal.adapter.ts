import { Injectable } from '@nestjs/common';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { FaltanteFiscal, PreparacionFiscalPort } from '@modules/tenancy/domain/ports/preparacion-fiscal.port';
import { ConsultarPreparacionFiscalUseCase } from '../../application/preparacion/consultar-preparacion-fiscal.use-case';

/**
 * Le contesta a tenancy si el negocio tiene con qué emitir, con la MISMA
 * respuesta que ve la pantalla en `GET /fiscal/preparacion`: si la pantalla dice
 * "listo", el interruptor enciende, y si dice que falta algo, no.
 *
 * El tenant se abre explícito: la pregunta es por un negocio con nombre y
 * apellido, no por el que haya quedado en el contexto.
 */
@Injectable()
export class TenancyPreparacionFiscalAdapter extends PreparacionFiscalPort {
  constructor(private readonly consultar: ConsultarPreparacionFiscalUseCase) {
    super();
  }

  async faltantes(tenantId: string): Promise<FaltanteFiscal[]> {
    const preparacion = await TenantContext.run(tenantId, () => this.consultar.execute(new Date()));
    return preparacion.faltantes;
  }
}
