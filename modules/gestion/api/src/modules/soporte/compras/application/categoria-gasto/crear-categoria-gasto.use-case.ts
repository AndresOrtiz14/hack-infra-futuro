import { CategoriaGasto } from '../../domain/entities/categoria-gasto.entity';
import { CategoriaGastoRepository } from '../../domain/repositories/categoria-gasto.repository';
import { NombreCategoriaGastoDuplicadoException } from '../../compras.exceptions';

export interface CrearCategoriaGastoInput {
  nombre: string;
}

export interface CrearCategoriaGastoOutput {
  id: string;
}

export class CrearCategoriaGastoUseCase {
  constructor(private readonly categorias: CategoriaGastoRepository) {}

  async execute(input: CrearCategoriaGastoInput): Promise<CrearCategoriaGastoOutput> {
    const categoria = CategoriaGasto.crear({ nombre: input.nombre });
    // RN-17: unicidad por tenant, validada en el caso de uso (nombre ya normalizado).
    if (await this.categorias.existeNombre(categoria.nombre)) {
      throw new NombreCategoriaGastoDuplicadoException(categoria.nombre);
    }
    await this.categorias.guardar(categoria);
    return { id: categoria.id.toString() };
  }
}
