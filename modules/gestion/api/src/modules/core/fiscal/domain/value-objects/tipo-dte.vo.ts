import { ValueObject } from '@shared/domain/value-object';
import { TipoDteInvalidoException } from '../../fiscal.exceptions';


/** Códigos oficiales del SII para los DTE que emite Gestio. */
export type CodigoTipoDte = 33 | 34 | 39 | 41 | 52 | 56 | 61;

interface TipoDteProps {
  codigo: CodigoTipoDte;
}

const DESCRIPCIONES: Record<CodigoTipoDte, string> = {
  33: 'Factura electrónica',
  34: 'Factura exenta electrónica',
  39: 'Boleta electrónica',
  41: 'Boleta exenta electrónica',
  52: 'Guía de despacho electrónica',
  56: 'Nota de débito electrónica',
  61: 'Nota de crédito electrónica',
};

/**
 * Tipo de documento tributario electrónico según el catálogo del SII (RN-01).
 * Es el vínculo fiscal del documento comercial (venta, NC, ND, remito): el
 * módulo ventas decide QUÉ vende; este VO dice CÓMO se declara ante el SII.
 */
export class TipoDte extends ValueObject<TipoDteProps> {
  static readonly FACTURA = new TipoDte({ codigo: 33 });
  static readonly FACTURA_EXENTA = new TipoDte({ codigo: 34 });
  static readonly BOLETA = new TipoDte({ codigo: 39 });
  static readonly BOLETA_EXENTA = new TipoDte({ codigo: 41 });
  static readonly GUIA_DESPACHO = new TipoDte({ codigo: 52 });
  static readonly NOTA_DEBITO = new TipoDte({ codigo: 56 });
  static readonly NOTA_CREDITO = new TipoDte({ codigo: 61 });

  private constructor(props: TipoDteProps) {
    super(props);
  }

  static desdeCodigo(codigo: number): TipoDte {
    switch (codigo) {
      case 33:
        return TipoDte.FACTURA;
      case 34:
        return TipoDte.FACTURA_EXENTA;
      case 39:
        return TipoDte.BOLETA;
      case 41:
        return TipoDte.BOLETA_EXENTA;
      case 52:
        return TipoDte.GUIA_DESPACHO;
      case 56:
        return TipoDte.NOTA_DEBITO;
      case 61:
        return TipoDte.NOTA_CREDITO;
      default:
        throw new TipoDteInvalidoException(codigo);
    }
  }

  get codigo(): CodigoTipoDte {
    return this.props.codigo;
  }

  /**
   * Los códigos que viajan en envelope de boleta. Está acá, y no repetido en
   * cada consulta SQL, para que la separación boletas/resto no se pueda
   * desincronizar entre el dominio y la base.
   */
  static readonly CODIGOS_BOLETA: readonly CodigoTipoDte[] = [39, 41];

  /** Boletas (39 y 41): van en sobres de hasta 500; el resto hasta 2.000 (RN-14). */
  esBoleta(): boolean {
    return TipoDte.CODIGOS_BOLETA.includes(this.props.codigo);
  }

  descripcion(): string {
    return DESCRIPCIONES[this.props.codigo];
  }
}
