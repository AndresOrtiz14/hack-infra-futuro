import { Injectable } from '@nestjs/common';
import { CubrirPruebaHastaUseCase } from '@modules/tenancy/application/plan/cubrir-prueba-hasta.use-case';
import { PruebaDelNegocioPort } from '../../application/ports/prueba-del-negocio.port';

/**
 * Cumple `PruebaDelNegocioPort` con `CubrirPruebaHastaUseCase` de tenancy, que
 * aplica la regla del agregado con la fila del negocio tomada. Acá solo se
 * traduce.
 */
@Injectable()
export class TenancyPruebaDelNegocioAdapter extends PruebaDelNegocioPort {
  constructor(private readonly cubrir: CubrirPruebaHastaUseCase) {
    super();
  }

  async cubrirHasta(negocioId: string, hasta: Date): Promise<void> {
    await this.cubrir.execute({ tenantId: negocioId, hasta });
  }
}
