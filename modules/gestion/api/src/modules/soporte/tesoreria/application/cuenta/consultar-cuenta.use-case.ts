import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { CategoriaDeCajaRepository } from '../../domain/repositories/categoria-de-caja.repository';
import { CuentaListItem } from './listar-cuentas-activas.use-case';

export interface ConsultarCuentaInput {
  id: string;
}

export class ConsultarCuentaUseCase {
  constructor(
    private readonly cuentas: CuentaRepository,
    private readonly categorias: CategoriaDeCajaRepository,
  ) {}

  async execute(input: ConsultarCuentaInput): Promise<CuentaListItem | null> {
    const cuenta = await this.cuentas.buscarPorId(UniqueEntityId.desde(input.id));
    if (cuenta == null) {
      return null;
    }
    const categoria = cuenta.categoriaId !== null ? await this.categorias.buscarPorId(cuenta.categoriaId) : null;
    return {
      id: cuenta.id.toString(),
      nombre: cuenta.nombre,
      tipo: cuenta.tipo.codigo,
      saldo: cuenta.saldo.pesos,
      activa: cuenta.activa,
      esPrincipal: cuenta.esPrincipal,
      categoria: categoria !== null ? { id: categoria.id.toString(), nombre: categoria.nombre } : null,
      fondoFijo: cuenta.fondoFijo?.pesos ?? null,
      topeDeEfectivo: cuenta.topeDeEfectivo?.pesos ?? null,
    };
  }
}
