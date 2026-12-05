import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { CategoriaDeCajaRepository } from '../../domain/repositories/categoria-de-caja.repository';
import { CuentaNoEncontradaException, CategoriaNoEncontradaException } from '../../tesoreria.exceptions';

export interface CambiarCategoriaDeCuentaInput {
  cuentaId: string;
  /** Null quita la categoría. */
  categoriaId: string | null;
}

/**
 * Etiqueta una cuenta con su categoría de uso (o se la quita). Es
 * organización pura: no mueve plata ni cambia reglas, así que no pide clave —
 * cualquiera con el módulo de tesorería puede ordenar el mueble.
 */
export class CambiarCategoriaDeCuentaUseCase {
  constructor(
    private readonly cuentas: CuentaRepository,
    private readonly categorias: CategoriaDeCajaRepository,
  ) {}

  async execute(input: CambiarCategoriaDeCuentaInput): Promise<void> {
    const cuenta = await this.cuentas.buscarPorId(UniqueEntityId.desde(input.cuentaId));
    if (cuenta == null || !cuenta.activa) {
      throw new CuentaNoEncontradaException(input.cuentaId);
    }
    let categoriaId: UniqueEntityId | null = null;
    if (input.categoriaId !== null) {
      categoriaId = UniqueEntityId.desde(input.categoriaId);
      const categoria = await this.categorias.buscarPorId(categoriaId);
      if (categoria == null) {
        throw new CategoriaNoEncontradaException(input.categoriaId);
      }
    }
    cuenta.cambiarCategoria(categoriaId);
    await this.cuentas.guardar(cuenta);
  }
}
