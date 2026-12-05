import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { CuentaNoEncontradaException } from '../../tesoreria.exceptions';

export interface ActivarCuentaInput {
  cuentaId: string;
}

export class ActivarCuentaUseCase {
  constructor(private readonly cuentas: CuentaRepository) {}

  async execute(input: ActivarCuentaInput): Promise<void> {
    const cuenta = await this.cuentas.buscarPorId(UniqueEntityId.desde(input.cuentaId));
    if (cuenta == null) {
      throw new CuentaNoEncontradaException(input.cuentaId);
    }
    cuenta.activar();
    await this.cuentas.guardar(cuenta);
  }
}
