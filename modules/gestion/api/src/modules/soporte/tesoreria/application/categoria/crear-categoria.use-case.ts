import { CategoriaDeCaja } from '../../domain/entities/categoria-de-caja.entity';
import { CategoriaDeCajaRepository } from '../../domain/repositories/categoria-de-caja.repository';
import { CategoriaDuplicadaException } from '../../tesoreria.exceptions';

/**
 * El negocio crea su propia categoría de caja ("Delivery", "Feria del
 * sábado"). RN-31: el nombre es único dentro del negocio, sin distinguir
 * mayúsculas — dos "delivery" en el selector solo confunden.
 */
export class CrearCategoriaUseCase {
  constructor(private readonly categorias: CategoriaDeCajaRepository) {}

  async execute(input: { nombre: string }): Promise<{ id: string }> {
    const categoria = CategoriaDeCaja.crear({ nombre: input.nombre }); // valida el vacío
    const existentes = await this.categorias.listar();
    if (existentes.some((c) => c.nombre.toLowerCase() === categoria.nombre.toLowerCase())) {
      throw new CategoriaDuplicadaException(categoria.nombre);
    }
    await this.categorias.guardar(categoria);
    return { id: categoria.id.toString() };
  }
}
