import {
  ConstanciaDelAgenteRepository,
  ConstanciaGuardada,
} from '../../../domain/repositories/constancia-del-agente.repository';

/** Implementación en memoria de `ConstanciaDelAgenteRepository` (para los specs). */
export class InMemoryConstanciaDelAgenteRepository extends ConstanciaDelAgenteRepository {
  private readonly guardadas = new Map<string, ConstanciaGuardada>();

  deIntento(intentoId: string): Promise<ConstanciaGuardada | null> {
    return Promise.resolve(this.guardadas.get(intentoId.toLowerCase()) ?? null);
  }

  guardar(intentoId: string, constancia: ConstanciaGuardada): Promise<void> {
    if (!this.guardadas.has(intentoId.toLowerCase()))
      this.guardadas.set(intentoId.toLowerCase(), constancia);
    return Promise.resolve();
  }
}
