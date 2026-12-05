import { CategoriaDeCaja } from '../../domain/entities/categoria-de-caja.entity';
import { CategoriaDeCajaRepository } from '../../domain/repositories/categoria-de-caja.repository';

export interface CategoriaDTO {
  id: string;
  nombre: string;
  predefinida: boolean;
}

/**
 * Las categorías que el sistema le regala a todo negocio. Son un punto de
 * partida, no una imposición: las propias conviven con ellas y valen lo mismo.
 *
 *  - Mostrador: la caja donde se cobra todo el día.
 *  - Caja chica: la plata suelta de los gastos menudos (el hielo, el flete).
 *  - Reserva: lo que se guarda aparte y no se toca en el turno.
 */
export const CATEGORIAS_PREDEFINIDAS = ['Mostrador', 'Caja chica', 'Reserva'] as const;

/**
 * Lista las categorías del tenant, sembrando las predefinidas la PRIMERA vez
 * (RN-32). Se siembran acá y no en una migración porque las migraciones no
 * saben de tenants: cada negocio nuevo las necesita al llegar, no solo los
 * que existían cuando se corrió el script.
 */
export class ListarCategoriasUseCase {
  constructor(private readonly categorias: CategoriaDeCajaRepository) {}

  async execute(): Promise<CategoriaDTO[]> {
    let todas = await this.categorias.listar();
    if (todas.length === 0) {
      for (const nombre of CATEGORIAS_PREDEFINIDAS) {
        await this.categorias.guardar(CategoriaDeCaja.crear({ nombre, predefinida: true }));
      }
      todas = await this.categorias.listar();
    }
    return todas.map((c) => ({
      id: c.id.toString(),
      nombre: c.nombre,
      predefinida: c.predefinida,
    }));
  }
}
