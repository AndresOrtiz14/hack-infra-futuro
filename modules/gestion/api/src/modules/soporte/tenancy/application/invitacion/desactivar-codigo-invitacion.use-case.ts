import { CodigoInvitacionRepository } from '../../domain/repositories/codigo-invitacion.repository';
import { CodigoInvitacionNoEncontradoException } from '../../tenancy.exceptions';

export interface DesactivarCodigoInvitacionInput {
  codigo: string;
}

export class DesactivarCodigoInvitacionUseCase {
  constructor(private readonly codigos: CodigoInvitacionRepository) {}

  async execute(input: DesactivarCodigoInvitacionInput): Promise<void> {
    const codigo = await this.codigos.buscarPorCodigo(input.codigo);
    if (codigo == null) {
      throw new CodigoInvitacionNoEncontradoException(input.codigo);
    }
    codigo.desactivar();
    await this.codigos.guardar(codigo);
  }
}
