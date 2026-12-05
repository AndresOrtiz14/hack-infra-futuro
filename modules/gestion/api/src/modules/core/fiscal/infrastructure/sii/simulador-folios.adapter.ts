import { ProveedorFoliosPort, CafSolicitado } from '../../domain/ports/proveedor-folios.port';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { RangoFolios } from '../../domain/value-objects/rango-folios.vo';
import { ArchivoCaf } from '../../domain/value-objects/archivo-caf.vo';
import { AmbienteSii } from '../../domain/value-objects/ambiente-sii.vo';

export class SimuladorFoliosAdapter implements ProveedorFoliosPort {
  private readonly contadores = new Map<number, number>();

  async solicitarCaf(tipoDte: TipoDte, cantidad: number): Promise<CafSolicitado> {
    const ultimo = this.contadores.get(tipoDte.codigo) ?? 0;
    const desde = ultimo + 1;
    const hasta = ultimo + cantidad;

    this.contadores.set(tipoDte.codigo, hasta);

    return {
      // El simulador no le pregunta a ningún SII: llamar a esto "producción"
      // sería mentir en la única columna que existe para no confundirlos.
      ambiente: AmbienteSii.CERTIFICACION,
      rango: RangoFolios.crear(desde, hasta),
      archivo: ArchivoCaf.crear({ contenidoXml: '<AUTORIZACION>Simulador</AUTORIZACION>' }),
      fechaAutorizacion: new Date(),
    };
  }
}
