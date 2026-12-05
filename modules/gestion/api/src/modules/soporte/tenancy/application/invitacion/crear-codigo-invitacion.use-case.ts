import { CodigoInvitacion } from '../../domain/entities/codigo-invitacion.entity';
import { CodigoInvitacionRepository } from '../../domain/repositories/codigo-invitacion.repository';

export interface CrearCodigoInvitacionInput {
  codigo: string;
  usosMaximos: number;
  venceEl?: Date | null;
}

export interface CrearCodigoInvitacionOutput {
  id: string;
}

export class CrearCodigoInvitacionUseCase {
  constructor(private readonly codigos: CodigoInvitacionRepository) {}

  async execute(input: CrearCodigoInvitacionInput): Promise<CrearCodigoInvitacionOutput> {
    const codigo = CodigoInvitacion.crear({
      codigo: input.codigo,
      usosMaximos: input.usosMaximos,
      venceEl: input.venceEl ?? null,
    });
    await this.codigos.guardar(codigo);
    return { id: codigo.id.toString() };
  }
}
