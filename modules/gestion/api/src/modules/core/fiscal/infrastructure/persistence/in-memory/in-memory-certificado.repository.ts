import { InMemoryRepository } from '@shared/infrastructure/in-memory-repository';
import { CertificadoDigital } from '../../../domain/entities/certificado-digital.entity';
import { CertificadoRepository } from '../../../domain/repositories/certificado.repository';
import { CertificadoCargadoAlMismoTiempoException } from '../../../fiscal.exceptions';

export class InMemoryCertificadoRepository extends InMemoryRepository<CertificadoDigital> implements CertificadoRepository {
  async vigente(hoy: Date): Promise<CertificadoDigital | null> {
    return this.todos().find((cert) => cert.estaVigente(hoy)) ?? null;
  }

  async listar(): Promise<CertificadoDigital[]> {
    return this.todos();
  }

  /** En memoria el agregado ya es el guardado: solo se cuida de no revivir uno borrado. */
  guardarAlertaVencimiento(certificado: CertificadoDigital): Promise<void> {
    if (this.store.has(certificado.id.toString())) {
      this.store.set(certificado.id.toString(), certificado);
    }
    return Promise.resolve();
  }

  async descartarLosOtros(idQueSeQueda: string): Promise<void> {
    if (!this.store.has(idQueSeQueda)) {
      throw new CertificadoCargadoAlMismoTiempoException();
    }
    for (const cert of this.todos()) {
      if (cert.id.toString() !== idQueSeQueda) {
        this.store.delete(cert.id.toString());
      }
    }
  }
}
