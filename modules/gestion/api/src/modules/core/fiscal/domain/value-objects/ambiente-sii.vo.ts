import { ValueObject } from '@shared/domain/value-object';
import { AmbienteSiiInvalidoException } from '../../fiscal.exceptions';

interface AmbienteSiiProps {
  codigo: 0 | 1;
}

/**
 * EN QUÉ SII SE ESTÁ TRABAJANDO: el de pruebas o el de verdad.
 *
 * El SII tiene dos mundos separados. En **certificación** se emiten documentos
 * SIN valor tributario, para probar. En **producción** cada documento es real y
 * queda en el registro del contribuyente para siempre.
 *
 * ⚠️ LOS FOLIOS DE UNO NO SIRVEN EN EL OTRO. Un CAF autorizado en
 * certificación no vale para emitir de verdad, y al revés tampoco. El SII los
 * emite por separado y los valida por separado.
 *
 * POR QUÉ ESTO EXISTE COMO CONCEPTO Y NO COMO UN NÚMERO SUELTO. El sistema
 * guardaba los CAF sin registrar de qué ambiente venían. El día que un negocio
 * pasara de certificación a producción, sus folios de prueba habrían quedado en
 * la base, vigentes y con saldo, y el sistema los habría elegido para emitir en
 * serio: cada boleta habría salido firmada con un folio de mentira, rechazada
 * por el SII, y con el papel ya entregado al cliente. Ese es exactamente el
 * error que este value object impide que se pueda cometer.
 *
 * Se guarda con nombre y no con el número crudo: la columna se lee en medio de
 * un problema, y "certificacion" dice lo que dice mientras que "0" hay que ir a
 * buscarlo a la documentación.
 */
export class AmbienteSii extends ValueObject<AmbienteSiiProps> {
  /** Pruebas del SII. Los documentos NO tienen valor tributario. */
  static readonly CERTIFICACION = new AmbienteSii({ codigo: 0 });
  /** El SII de verdad. Cada documento es real e irreversible. */
  static readonly PRODUCCION = new AmbienteSii({ codigo: 1 });

  private constructor(props: AmbienteSiiProps) {
    super(props);
  }

  /** Desde el número que usa SimpleAPI (y la variable `SIMPLEAPI_AMBIENTE`). */
  static desdeCodigo(codigo: number): AmbienteSii {
    if (codigo === 0) return AmbienteSii.CERTIFICACION;
    if (codigo === 1) return AmbienteSii.PRODUCCION;
    throw new AmbienteSiiInvalidoException(String(codigo));
  }

  /** Desde lo guardado en la base. */
  static desdeNombre(nombre: string): AmbienteSii {
    const limpio = (nombre ?? '').trim().toLowerCase();
    if (limpio === 'certificacion') return AmbienteSii.CERTIFICACION;
    if (limpio === 'produccion') return AmbienteSii.PRODUCCION;
    throw new AmbienteSiiInvalidoException(nombre);
  }

  get codigo(): 0 | 1 {
    return this.props.codigo;
  }

  /** Lo que va a la base y a los mensajes. */
  get nombre(): 'certificacion' | 'produccion' {
    return this.props.codigo === 0 ? 'certificacion' : 'produccion';
  }

  esProduccion(): boolean {
    return this.props.codigo === 1;
  }

  override toString(): string {
    return this.nombre;
  }
}
