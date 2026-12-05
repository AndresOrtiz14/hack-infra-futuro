import { CafRepository } from '../../domain/repositories/caf.repository';
import { EmisionDelNegocioPort } from '../../domain/ports/emision-del-negocio.port';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';

export interface EstadoDeLaGuiaElectronica {
  /** Si las guías que se emitan ahora van al SII. */
  electronica: boolean;
  /** Por qué no, cuando no: la emisión apagada o sin folios de guía cargados. */
  motivo: 'emision_apagada' | 'sin_folios' | null;
  /** Folios de guía que quedan en los archivos vigentes. */
  foliosDisponibles: number;
}

/**
 * ¿LAS GUÍAS SALEN ELECTRÓNICAS? Lo que la pantalla de despachos y la de
 * traspasos necesitan para decirlo claro, y para mandar a pedir folios cuando
 * faltan. Solo lee. Mismas reglas que `EmitirGuiaDeDespachoUseCase`.
 */
export class ConsultarGuiaElectronicaUseCase {
  constructor(
    private readonly cafs: CafRepository,
    private readonly emision: EmisionDelNegocioPort,
  ) {}

  async execute(ahora: Date): Promise<EstadoDeLaGuiaElectronica> {
    const vigentes = (await this.cafs.listar()).filter(
      (caf) => caf.tipoDte.codigo === TipoDte.GUIA_DESPACHO.codigo && !caf.estaVencido(ahora),
    );
    const foliosDisponibles = vigentes.reduce((s, caf) => s + caf.foliosDisponibles(), 0);
    if (!(await this.emision.estaEncendida())) {
      return { electronica: false, motivo: 'emision_apagada', foliosDisponibles };
    }
    if (foliosDisponibles === 0) {
      return { electronica: false, motivo: 'sin_folios', foliosDisponibles };
    }
    return { electronica: true, motivo: null, foliosDisponibles };
  }
}
