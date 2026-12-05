import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CuentaPorMedioPort } from '../ports/cuenta-por-medio.port';
import { DestinoPorMedioRepository } from '../../domain/repositories/destino-por-medio.repository';
import { MedioPago } from '../../domain/value-objects/medio-pago.vo';
import { MedioSinCuentaConfiguradaException } from '../../tesoreria.exceptions';

/**
 * Convierte el medio en cuenta desde la configuración del local. Si no hay,
 * lanza: nunca cae a la caja en silencio.
 */
export class ResolverCuentaPorMedioAdapter implements CuentaPorMedioPort {
  constructor(private readonly destinos: DestinoPorMedioRepository) {}

  async resolver(medio: string): Promise<UniqueEntityId> {
    // Valida el código: un medio desconocido no puede tener cuenta.
    const codigo = MedioPago.desdeCodigo(medio).codigo;
    const cuentaId = await this.destinos.cuentaPara(codigo);
    if (cuentaId === null) {
      throw new MedioSinCuentaConfiguradaException(codigo);
    }
    return cuentaId;
  }
}
