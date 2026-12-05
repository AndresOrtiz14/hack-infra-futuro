import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DocumentoTributario } from '../../../domain/entities/documento-tributario.entity';
import { SobreEnvio } from '../../../domain/entities/sobre-envio.entity';
import { SobreEnvioRepository } from '../../../domain/repositories/sobre-envio.repository';
import { DocumentoTributarioRepository } from '../../../domain/repositories/documento-tributario.repository';

/**
 * Implementación en memoria de `SobreEnvioRepository`. `guardarConDocumentos`
 * no puede ser transaccional acá (no hay transacciones en memoria): guarda
 * secuencial, suficiente como doble de test.
 */
export class InMemorySobreEnvioRepository
  extends InMemoryRepository<SobreEnvio>
  implements SobreEnvioRepository
{
  constructor(private readonly documentos: DocumentoTributarioRepository) {
    super();
  }

  async guardarConDocumentos(sobre: SobreEnvio, docs: DocumentoTributario[]): Promise<void> {
    await this.guardar(sobre);
    for (const doc of docs) {
      await this.documentos.guardar(doc);
    }
  }

  async pendientesDeConsulta(ahora: Date): Promise<SobreEnvio[]> {
    return this.todos()
      .filter((s) => s.estado === 'enviado' && s.proximaConsultaEn.getTime() <= ahora.getTime())
      .sort((a, b) => a.proximaConsultaEn.getTime() - b.proximaConsultaEn.getTime());
  }

  async reclamarParaConsulta(id: UniqueEntityId, ahora: Date, hasta: Date): Promise<SobreEnvio | null> {
    const sobre = await this.buscarPorId(id);
    if (sobre === null || sobre.estado !== 'enviado' || sobre.proximaConsultaEn.getTime() > ahora.getTime()) {
      return null;
    }
    sobre.reservarConsultaHasta(hasta);
    await this.guardar(sobre);
    return sobre;
  }

  async atascadosEnEnvio(limite: Date): Promise<SobreEnvio[]> {
    return this.todos()
      .filter((s) => s.estado === 'enviando' && s.enviadoEn.getTime() <= limite.getTime())
      .sort((a, b) => a.enviadoEn.getTime() - b.enviadoEn.getTime());
  }

  /** Para que los specs puedan mirar los rastros ('enviando'/'fallido') sin abrir la base del doble. */
  async porEstado(estado: SobreEnvio['estado']): Promise<SobreEnvio[]> {
    return this.todos().filter((s) => s.estado === estado);
  }
}
