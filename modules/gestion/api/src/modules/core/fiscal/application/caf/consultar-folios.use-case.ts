import { CafRepository } from '../../domain/repositories/caf.repository';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';

export interface ResumenFolios {
  tipoDte: number;
  tipoNombre: string;
  foliosDisponibles: number;
  vencimientoMasProximo: Date | null;
}

/**
 * Los folios que le quedan al negocio, por tipo de documento.
 *
 * SOLO LOS QUE SIRVEN (29-11-2026). Un archivo de folios vence a los seis
 * meses, y lo que le quedaba ya no se puede usar. Antes se sumaba igual, y la
 * pantalla decía que había más folios de los que de verdad se podían usar. El
 * tipo sigue apareciendo aunque todos sus archivos estén vencidos: en cero.
 */
export class ConsultarFoliosUseCase {
  constructor(
    private readonly cafs: CafRepository,
  ) {}

  async execute(hoy: Date = new Date()): Promise<ResumenFolios[]> {
    const cafs = await this.cafs.listar();
    const resumen: Record<number, ResumenFolios> = {};

    for (const caf of cafs) {
      const tipo = caf.tipoDte.codigo;
      if (!resumen[tipo]) {
        resumen[tipo] = {
          tipoDte: tipo,
          tipoNombre: TipoDte.desdeCodigo(tipo).descripcion(),
          foliosDisponibles: 0,
          vencimientoMasProximo: null,
        };
      }

      if (caf.estaVencido(hoy)) {
        continue;
      }
      resumen[tipo].foliosDisponibles += caf.foliosDisponibles();

      const v = caf.fechaVencimiento();
      if (!resumen[tipo].vencimientoMasProximo || v < resumen[tipo].vencimientoMasProximo!) {
        resumen[tipo].vencimientoMasProximo = v;
      }
    }

    return Object.values(resumen);
  }
}
