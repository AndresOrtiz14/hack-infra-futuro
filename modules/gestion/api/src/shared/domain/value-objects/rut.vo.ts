import { ValueObject } from '../value-object';
import { RutInvalidoException } from '@shared/shared.exceptions';

interface RutProps {
  cuerpo: number;
  dv: string;
}

/**
 * RUT chileno con dígito verificador por módulo 11.
 *
 * Portado 1:1 de la referencia Django (`core/domain/rut.py` de biobio-saas):
 * tolera puntos y 'k' minúscula ('76.123.456-7', '6-k'); sin guion es
 * inválido porque el DV queda ambiguo.
 */
export class Rut extends ValueObject<RutProps> {
  private constructor(props: RutProps) {
    super(props);
  }

  /** DV de un cuerpo de RUT por módulo 11: '0'-'9' o 'K'. */
  static digitoVerificador(cuerpo: number): string {
    let suma = 0;
    let multiplicador = 2;
    for (const digito of [...String(cuerpo)].reverse()) {
      suma += Number(digito) * multiplicador;
      multiplicador = multiplicador === 7 ? 2 : multiplicador + 1;
    }
    const resto = 11 - (suma % 11);
    if (resto === 11) {
      return '0';
    }
    if (resto === 10) {
      return 'K';
    }
    return String(resto);
  }

  static crear(raw: string): Rut {
    const limpio = (raw ?? '').trim().replace(/\./g, '').toUpperCase();
    const separador = limpio.indexOf('-');
    if (separador < 0) {
      throw new RutInvalidoException(raw);
    }
    const cuerpoStr = limpio.slice(0, separador);
    const dv = limpio.slice(separador + 1);
    if (!/^\d+$/.test(cuerpoStr)) {
      throw new RutInvalidoException(raw);
    }
    const cuerpo = parseInt(cuerpoStr, 10);
    if (Rut.digitoVerificador(cuerpo) !== dv) {
      throw new RutInvalidoException(raw);
    }
    return new Rut({ cuerpo, dv });
  }

  /** Forma canónica sin puntos: '76123456-0'. */
  get valor(): string {
    return `${this.props.cuerpo}-${this.props.dv}`;
  }

  /** Para mostrar: '76.123.456-0'. */
  get formateado(): string {
    const miles = String(this.props.cuerpo).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return `${miles}-${this.props.dv}`;
  }

  override toString(): string {
    return this.valor;
  }

  /**
   * Igual motivo que `Money.toJSON()` (ver ese comentario): sin esto,
   * `JSON.stringify` serializa el `props` interno (`{cuerpo, dv}`) en vez del
   * getter público `valor`. `Rut` viaja embebido en `ReceptorFiscal` dentro
   * del `SnapshotFiscal` de `comprobante.emitido`/`nota-credito.emitida`/
   * `nota-debito.emitida` (ver `ventas/domain/value-objects/receptor-fiscal.vo.ts`),
   * y el handler de `fiscal` que arma el DTE ya lee `snapshot.receptor.rut.valor`
   * asumiendo esta forma — sin `toJSON()` esa lectura da `undefined` en cuanto
   * el evento pasa por el outbox (persistido y redespachado).
   */
  toJSON(): { valor: string } {
    return { valor: this.valor };
  }
}
