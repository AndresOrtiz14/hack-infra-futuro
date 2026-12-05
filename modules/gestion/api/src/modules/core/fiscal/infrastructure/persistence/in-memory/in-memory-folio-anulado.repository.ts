import { FolioAnulado, FolioAnuladoRepository } from '../../../domain/repositories/folio-anulado.repository';

type Anotado = FolioAnulado & { dteId?: string; ambiente: string };

/**
 * Para los specs, igual que el resto de los in-memory de este módulo. Como en
 * la base, anota y lee en el ambiente activo: un mismo número puede estar
 * anulado una vez en certificación y otra en producción.
 */
export class InMemoryFolioAnuladoRepository implements FolioAnuladoRepository {
  private readonly anulados: Anotado[] = [];

  constructor(private readonly ambienteActivo: () => string = () => 'certificacion') {}

  async registrar(anulado: FolioAnulado): Promise<void> {
    if (this.yaEsta(anulado)) {
      // El mismo invariante que el único de la tabla: un folio se quema UNA vez.
      throw new Error(`El folio ${anulado.folio} del tipo ${anulado.tipoDte} ya estaba anulado`);
    }
    this.anulados.push({ ...anulado, ambiente: this.ambienteActivo() });
  }

  registrarUnaVez(anulado: FolioAnulado & { dteId?: string }): Promise<boolean> {
    if (this.yaEsta(anulado)) {
      return Promise.resolve(false);
    }
    this.anulados.push({ ...anulado, ambiente: this.ambienteActivo() });
    return Promise.resolve(true);
  }

  delDocumento(dteId: string): Promise<number[]> {
    return Promise.resolve(
      this.anulados
        .filter((a) => a.dteId === dteId)
        .sort((a, b) => a.anuladoEn.getTime() - b.anuladoEn.getTime())
        .map((a) => a.folio),
    );
  }

  async delDiaChileno(dia: string): Promise<FolioAnulado[]> {
    return this.anulados
      .filter((a) => a.dia === dia && a.ambiente === this.ambienteActivo())
      .sort((a, b) => a.folio - b.folio)
      .map(({ ambiente: _ambiente, ...anulado }) => anulado);
  }

  private yaEsta(anulado: FolioAnulado): boolean {
    const ambiente = this.ambienteActivo();
    return this.anulados.some(
      (a) => a.ambiente === ambiente && a.tipoDte === anulado.tipoDte && a.folio === anulado.folio,
    );
  }
}
