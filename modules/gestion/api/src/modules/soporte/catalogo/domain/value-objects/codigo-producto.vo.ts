import { ValueObject } from '@shared/domain/value-object';
import { CodigoProductoInvalidoException } from '../../catalogo.exceptions';

interface CodigoProductoProps {
  valor: string;
}

/**
 * Código de producto (SKU corto). Se normaliza a MAYÚSCULAS y sin espacios en
 * los bordes; no admite espacios internos ni valor vacío (RN-02).
 * La unicidad por tenant NO vive acá: la garantiza el caso de uso consultando
 * `ProductoRepository.existeCodigo` (RN-03).
 */
/** El código y su gemelo de 12 o 13 dígitos (ver `CodigoProducto.formas`). */
export function formasDelCodigo(codigo: string): string[] {
  const c = codigo.trim().toUpperCase();
  if (/^\d{12}$/.test(c)) return [c, `0${c}`];
  if (/^0\d{12}$/.test(c)) return [c, c.slice(1)];
  return [c];
}

export class CodigoProducto extends ValueObject<CodigoProductoProps> {
  static readonly LARGO_MAXIMO = 20;

  private constructor(props: CodigoProductoProps) {
    super(props);
  }

  static crear(valor: string): CodigoProducto {
    const normalizado = valor.trim().toUpperCase();
    if (normalizado === '') {
      throw new CodigoProductoInvalidoException(valor, 'no puede estar vacío');
    }
    if (/\s/.test(normalizado)) {
      throw new CodigoProductoInvalidoException(valor, 'no puede contener espacios');
    }
    if (normalizado.length > CodigoProducto.LARGO_MAXIMO) {
      throw new CodigoProductoInvalidoException(
        valor,
        `supera los ${CodigoProducto.LARGO_MAXIMO} caracteres`,
      );
    }
    return new CodigoProducto({ valor: normalizado });
  }

  get valor(): string {
    return this.props.valor;
  }

  /**
   * EL CÓDIGO CON SU GEMELO. El UPC-A de 12 dígitos (lo que traen los
   * importados de EE.UU.) es el mismo que su EAN-13 con un cero adelante, y la
   * pistola manda uno u otro según cómo esté configurada. Si el producto se
   * cargó con uno y se busca con el otro, el catálogo decía que no existía, y
   * al guardar dejaba crear otra ficha para lo mismo, con el stock partido.
   *
   * Es la misma regla de `formasDelCodigo` (`lib/codigo-barras.ts` del front),
   * que usan el mostrador y la consulta de precio. El valor guardado no se
   * cambia: se busca y se compara por las dos formas.
   */
  get formas(): string[] {
    return formasDelCodigo(this.props.valor);
  }

  override toString(): string {
    return this.valor;
  }
}
